import { Prisma } from "@prisma/client";
import { validateStartNewTermInput } from "./startNewTerm.service";
import { heldPupils, requireAdmin, ROLLOVER_LOCK } from "./academicRollover.service";
import { currentAcademicYear, openedByRollover, termState, yearError } from "./yearEnrollment.service";

/**
 * Preparing a year, opening a term and closing a term: three separate steps, none of which moves a pupil.
 * A prepared term exists but nobody can enter work in it until an administrator opens it.
 */
type NewTerm = { name: string; academicYear: string; startDate: Date; endDate: Date };
const day = (date: Date) => date.toISOString().slice(0, 10);
const overlap = (a: { startDate: Date; endDate: Date }, b: { startDate: Date; endDate: Date }) => a.startDate <= b.endDate && a.endDate >= b.startDate;

const guarded = (error: any): never => {
  if (["P2002", "P2034"].includes(error?.code)) throw yearError("Something changed at the same moment. Nothing was saved. Refresh and try again.");
  // The existing date checks throw plain objects.
  if (error?.status && !(error instanceof Error)) throw yearError(error.message, error.status);
  throw error;
};
const locked = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 30_000 } as const;

function readTerms(raw: any): NewTerm[] {
  if (!/^\d{4}$/.test(String(raw?.academicYear ?? "")) || !Array.isArray(raw.terms) || !raw.terms.length) throw yearError("Enter the year and the dates of at least one term", 400);
  const terms = raw.terms.map((term: any) => validateStartNewTermInput({ ...term, academicYear: raw.academicYear })) as NewTerm[];
  if (new Set(terms.map((term) => term.name)).size !== terms.length) throw yearError("A term is listed twice", 400);
  const ordered = [...terms].sort((a, b) => a.name.localeCompare(b.name));
  for (const [index, term] of ordered.entries()) {
    if (day(term.startDate).slice(0, 4) !== raw.academicYear || day(term.endDate).slice(0, 4) !== raw.academicYear) throw yearError(`${term.name} must start and end in ${raw.academicYear}`, 400);
    if (index && ordered[index - 1].endDate >= term.startDate) throw yearError(`${term.name} must start after ${ordered[index - 1].name} ends`, 400);
  }
  return ordered;
}

async function planYear(client: any, raw: any) {
  const terms = readTerms(raw);
  const academicYear = terms[0].academicYear;
  const current = await currentAcademicYear(client);
  if (current && academicYear < current) throw yearError(`${academicYear} is already over. The school is working in ${current}.`);
  if (current && Number(academicYear) > Number(current.slice(0, 4)) + 1) throw yearError(`Prepare ${Number(current.slice(0, 4)) + 1} first`);
  const classes = await client.class.findMany({
    where: { isArchived: false },
    select: {
      id: true, name: true, _count: { select: { classSubjects: true } },
      terms: { select: { id: true, name: true, academicYear: true, startDate: true, endDate: true, isActive: true, isLocked: true, _count: { select: { assignments: true, attendanceSessions: true, assessments: true, grades: true, reportCards: true } } } },
    },
    orderBy: { name: "asc" },
  });
  if (!classes.length) throw yearError("There are no active classes", 400);
  const create: Array<{ classId: number; className: string; term: NewTerm }> = [];
  const change: Array<{ termId: number; className: string; term: NewTerm }> = [];
  const conflicts: string[] = [];
  let unchanged = 0;
  for (const schoolClass of classes) for (const term of terms) {
    const existing = schoolClass.terms.find((entry: any) => entry.name === term.name && entry.academicYear === academicYear);
    const others = schoolClass.terms.filter((entry: any) => entry.id !== existing?.id && !(entry.academicYear === academicYear && terms.some((item) => item.name === entry.name)));
    const clash = others.find((entry: any) => overlap(term, entry));
    if (clash) { conflicts.push(`${schoolClass.name}: ${term.name} overlaps ${clash.name} ${clash.academicYear}`); continue; }
    if (!existing) create.push({ classId: schoolClass.id, className: schoolClass.name, term });
    else if (day(existing.startDate) === day(term.startDate) && day(existing.endDate) === day(term.endDate)) unchanged += 1;
    else if (termState(existing) === "PREPARED" && Object.values(existing._count).every((count) => count === 0)) change.push({ termId: existing.id, className: schoolClass.name, term });
    else conflicts.push(`${schoolClass.name}: ${term.name} ${academicYear} is already in use, so its dates are kept`);
  }
  return {
    academicYear, terms, create, change, unchanged, conflicts,
    classes: classes.map((entry: any) => ({ id: entry.id, name: entry.name })),
    reminders: classes.filter((entry: any) => entry._count.classSubjects === 0).map((entry: any) => `${entry.name} has no subjects yet.`),
    combinedGroups: await client.teachingGroup.count({ where: { isActive: true } }),
    confirmation: `PREPARE ${academicYear}`,
  };
}

/** Changes nothing. */
export const previewYear = (client: any, raw: any) => planYear(client, raw).catch(guarded);

export async function prepareYear(client: any, actorId: number, raw: any) {
  return client.$transaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ROLLOVER_LOCK})`;
    await requireAdmin(tx, actorId);
    const plan = await planYear(tx, raw);
    if (raw?.confirmation !== plan.confirmation) throw yearError(`Type ${plan.confirmation} to confirm`, 400);
    if (plan.conflicts.length) throw yearError(plan.conflicts.join(". "));
    for (const item of plan.create) await tx.term.create({ data: { classId: item.classId, name: item.term.name, academicYear: plan.academicYear, startDate: item.term.startDate, endDate: item.term.endDate, isActive: false, isLocked: false } });
    for (const item of plan.change) await tx.term.update({ where: { id: item.termId }, data: { startDate: item.term.startDate, endDate: item.term.endDate } });
    const combinedPeriods = await carryCombinedGroups(tx, plan.academicYear, plan.terms.map((term) => term.name));
    if (plan.create.length || plan.change.length || combinedPeriods) await audit(tx, actorId, plan.academicYear, "YEAR_PREPARED", { created: plan.create.length, changed: plan.change.length, combinedPeriods });
    return { academicYear: plan.academicYear, created: plan.create.length, changed: plan.change.length, unchanged: plan.unchanged, combinedPeriods };
  }, locked).catch(guarded);
}

/** A combined class needs its own period for each new term, or its gradebook would stay on the old year. */
async function carryCombinedGroups(tx: any, academicYear: string, names: string[]) {
  const groups = await tx.teachingGroup.findMany({ where: { isActive: true }, select: { id: true, classes: { where: { isActive: true }, select: { id: true, classSubject: { select: { classId: true } } } } } });
  let created = 0;
  for (const group of groups) for (const name of names) {
    const lanes: Array<{ laneId: number; termId: number }> = [];
    for (const lane of group.classes) {
      const term = await tx.term.findFirst({ where: { classId: lane.classSubject.classId, name, academicYear }, select: { id: true } });
      if (term) lanes.push({ laneId: lane.id, termId: term.id });
    }
    if (lanes.length < 2 || lanes.length !== group.classes.length) continue;
    if (await tx.teachingGroupTerm.findFirst({ where: { termId: { in: lanes.map((lane) => lane.termId) }, period: { teachingGroupId: group.id } }, select: { id: true } })) continue;
    const period = await tx.teachingGroupPeriod.create({ data: { teachingGroupId: group.id, name, academicYear } });
    for (const lane of lanes) await tx.teachingGroupTerm.create({ data: { teachingGroupPeriodId: period.id, teachingGroupClassId: lane.laneId, termId: lane.termId } });
    created += 1;
  }
  return created;
}

const audit = (tx: any, actorId: number, academicYear: string, event: string, metadata: any) =>
  tx.auditLog.create({ data: { actorUserId: String(actorId), actorRole: "ADMIN", action: "USER_UPDATED", entityType: "AcademicYear", entityId: academicYear, metadata: { event, academicYear, ...metadata } } });

/** Unfinished work in a term, by count. Shown before closing. It never prevents closing. */
export async function termReminders(client: any, raw: any) {
  const where = { academicYear: String(raw?.academicYear ?? ""), name: String(raw?.name ?? "") };
  const terms = await client.term.findMany({ where, select: { id: true, isActive: true, isLocked: true } });
  if (!terms.length) throw yearError("This term does not exist", 404);
  const termId = { in: terms.map((term: any) => term.id) };
  const [drafts, cards, openAssignments] = await Promise.all([
    client.attendanceSession.count({ where: { termId, status: "DRAFT" } }),
    client.reportCard.count({ where: { termId, status: { not: "PUBLISHED" } } }),
    client.assignment.count({ where: { termId, isLocked: false } }),
  ]);
  const list: string[] = [];
  if (drafts) list.push(`${drafts} registers are not submitted.`);
  if (openAssignments) list.push(`${openAssignments} assignments are still open for marks. After closing, no mark can be added.`);
  if (cards) list.push(`${cards} report cards are made but not published.`);
  const count = (state: string) => terms.filter((term: any) => termState(term) === state).length;
  return { ...where, open: count("OPEN"), prepared: count("PREPARED"), reminders: list };
}

export async function setTermOpen(client: any, actorId: number, raw: any, open: boolean) {
  const academicYear = String(raw?.academicYear ?? ""), name = String(raw?.name ?? "");
  const confirmation = `${open ? "OPEN" : "CLOSE"} ${name.toUpperCase()} ${academicYear}`;
  if (raw?.confirmation !== confirmation) throw yearError(`Type ${confirmation} to confirm`, 400);
  return client.$transaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ROLLOVER_LOCK})`;
    await requireAdmin(tx, actorId);
    const terms = await tx.term.findMany({ where: { academicYear, name, class: { isArchived: false } }, select: { id: true, isActive: true, isLocked: true } });
    const ids = terms.filter((term: any) => termState(term) === (open ? "PREPARED" : "OPEN")).map((term: any) => term.id);
    if (!ids.length) throw yearError(open ? "There is no prepared term to open" : "There is no open term to close");
    if (open) {
      const current = await currentAcademicYear(tx);
      // Pupils must be in the new year before its lists are used. This is the one thing that stops opening.
      if (current && academicYear !== current && !(await openedByRollover(tx, academicYear))) throw yearError(`Move pupils into ${academicYear} before opening its first term`);
    }
    await tx.term.updateMany({ where: { id: { in: ids } }, data: open ? { isActive: true, isLocked: false } : { isActive: false, isLocked: true } });
    await audit(tx, actorId, academicYear, open ? "TERM_OPENED" : "TERM_CLOSED", { name, classes: ids.length });
    return { academicYear, name, classes: ids.length, state: open ? "OPEN" : "CLOSED" };
  }, locked).catch(guarded);
}

const FINISH_LOCK = 62112028; // the same number as in the database's refuse_finished_year()

const kenyaYear = (year: string) => ({ gte: new Date(`${Number(year) - 1}-12-31T21:00:00.000Z`), lt: new Date(`${year}-12-31T21:00:00.000Z`) });

async function inspectFinish(client: any, academicYear: string) {
  const terms = await client.term.findMany({ where: { academicYear }, select: { id: true, name: true, isActive: true, isLocked: true, class: { select: { isArchived: true } } } });
  if (!terms.length) throw yearError("This year has no terms", 404);
  const finished = await client.finishedAcademicYear.findUnique({ where: { academicYear } });
  const current = await currentAcademicYear(client);
  const blockers: string[] = [];
  if (finished) blockers.push(`${academicYear} is already finished.`);
  else if (!current || academicYear >= current) blockers.push(`The school is still working in ${academicYear}. Move pupils into the next year first.`);
  else {
    const held = (await heldPupils(client, current)).length;
    if (held) blockers.push(`${held} held ${held === 1 ? "pupil has" : "pupils have"} no class in ${current} yet. Place them first.`);
    const open = [...new Set(terms.filter((term: any) => !term.class.isArchived && termState(term) === "OPEN").map((term: any) => term.name))];
    if (open.length) blockers.push(`Close ${open.join(" and ")} ${academicYear} first.`);
  }
  const termId = { in: terms.map((term: any) => term.id) };
  const counts = {
    // Registers outside every term are frozen too, by their date in Kenya, exactly as the database decides it.
    unsubmittedRegisters: await client.attendanceSession.count({ where: { status: "DRAFT", OR: [{ termId }, { termId: null, date: kenyaYear(academicYear) }] } }),
    unpublishedCards: await client.reportCard.count({ where: { termId, status: { not: "PUBLISHED" } } }),
  };
  const reminders: string[] = [];
  if (counts.unsubmittedRegisters) reminders.push(`${counts.unsubmittedRegisters} registers were never submitted and will stay that way.`);
  if (counts.unpublishedCards) reminders.push(`${counts.unpublishedCards} report cards were never published. They cannot be published afterwards.`);
  return { academicYear, blockers, reminders, counts, confirmation: `FINISH ${academicYear}` };
}

/** Changes nothing. */
export const previewFinish = (client: any, raw: any) => inspectFinish(client, String(raw?.academicYear ?? ""));

/** Makes a past year permanently read-only. Separate from closing a term, so late work can be completed first. */
export async function finishYear(client: any, actorId: number, raw: any) {
  return client.$transaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ROLLOVER_LOCK})`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${FINISH_LOCK})`;
    await requireAdmin(tx, actorId);
    const plan = await inspectFinish(tx, String(raw?.academicYear ?? ""));
    if (raw?.confirmation !== plan.confirmation) throw yearError(`Type ${plan.confirmation} to confirm`, 400);
    if (plan.blockers.length) throw yearError(plan.blockers.join(" "));
    if (JSON.stringify(raw?.acknowledged) !== JSON.stringify(plan.counts)) throw yearError(`Something in ${plan.academicYear} changed since you checked it. Check it again.`);
    // Terms of archived classes, or prepared terms nobody used, must not look open for ever.
    await tx.term.updateMany({ where: { academicYear: plan.academicYear, isLocked: false }, data: { isActive: false, isLocked: true } });
    const finished = await tx.finishedAcademicYear.create({ data: { academicYear: plan.academicYear, finishedById: actorId } });
    await audit(tx, actorId, plan.academicYear, "YEAR_FINISHED", plan.counts);
    return finished;
  }, { maxWait: 10_000, timeout: 60_000 }).catch(guarded);
}
