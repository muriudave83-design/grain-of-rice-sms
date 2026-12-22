import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { byGrade, classLevel, suggestNextClass } from "./gradeLadder.service";
import { classInYear, currentAcademicYear, openedByRollover, termState, yearError, yearPupilSelect, REPLACED_BY_REPEAT } from "./yearEnrollment.service";

/**
 * Moving pupils into the next year. Nothing here depends on finished marks, registers or report cards: unfinished
 * work is listed as reminders. Only a pupil whose own next step is unclear is held, and everyone else moves.
 * The move closes one enrollment and adds another. It never edits marks, grades, registers or report cards.
 */
export const rolloverError = (message: string, status = 400) => yearError(message, status);
export const ROLLOVER_LOCK = 62112027;

export type PupilAction = "PROMOTE" | "REPEAT" | "GRADUATE" | "LEAVE" | "HOLD";
export type ClassChoice = { sourceClassId: number; action: "PROMOTE" | "GRADUATE" | "HOLD"; destinationClassId?: number };
export type PupilDecision = { studentId: number; action: PupilAction; destinationClassId?: number; reason?: string };
export type RolloverPlan = { sourceYear: string; destinationYear: string; classes: ClassChoice[]; decisions: PupilDecision[] };
export type RolloverRow = {
  studentId: number; name: string; sourceClassId: number | null; sourceClassName: string | null; enrollmentId: number | null;
  /** False when the pupil's own class records disagree, so the year cannot be recorded for them. */
  verified: boolean;
  action: PupilAction; destinationClassId: number | null; destinationClassName: string | null; reason: string; notes: string[];
};

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const positive = (value: any) => Number.isSafeInteger(value) && value > 0;
const needsClass = (action: string) => action === "PROMOTE" || action === "REPEAT";
const fullName = (pupil: any) => `${pupil.firstName} ${pupil.lastName ?? ""}`.trim();

export const rolloverConfirmation = (sourceYear: string, destinationYear: string) => `ROLLOVER ${sourceYear} TO ${destinationYear}`;

export async function requireAdmin(tx: any, actorId: number) {
  const actor = await tx.user.findFirst({ where: { id: actorId, role: "ADMIN", isActive: true, isArchived: false, mustChangePassword: false }, select: { id: true } });
  if (!actor) throw rolloverError("Administrator access required", 403);
}

function normalize(raw: any): RolloverPlan {
  if (!raw || !/^\d{4}$/.test(raw.sourceYear) || !/^\d{4}$/.test(raw.destinationYear) || Number(raw.destinationYear) !== Number(raw.sourceYear) + 1) {
    throw rolloverError("The new academic year must be the year after the current one");
  }
  const classes = raw.classes ?? [], decisions = raw.decisions ?? [];
  if (!Array.isArray(classes) || classes.some((entry: any) => !positive(entry?.sourceClassId) || !["PROMOTE", "GRADUATE", "HOLD"].includes(entry.action) || (entry.action === "PROMOTE" && !positive(entry.destinationClassId)))) {
    throw rolloverError("Choose where each class goes next");
  }
  if (new Set(classes.map((entry: any) => entry.sourceClassId)).size !== classes.length) throw rolloverError("A class is listed twice");
  if (!Array.isArray(decisions) || decisions.some((entry: any) => !positive(entry?.studentId) || !["PROMOTE", "REPEAT", "GRADUATE", "LEAVE", "HOLD"].includes(entry.action) || (needsClass(entry.action) && !positive(entry.destinationClassId)))) {
    throw rolloverError("Choose a decision, and a class where one is needed, for each pupil you changed");
  }
  if (new Set(decisions.map((entry: any) => entry.studentId)).size !== decisions.length) throw rolloverError("A pupil is listed twice");
  const reasonOf = (entry: any) => String(entry.reason ?? "").trim().slice(0, 300);
  if (decisions.some((entry: any) => entry.action === "REPEAT" && !reasonOf(entry))) throw rolloverError("Give the reason for each pupil who repeats a class");
  return {
    sourceYear: raw.sourceYear,
    destinationYear: raw.destinationYear,
    classes: classes
      .map((entry: any) => ({ sourceClassId: entry.sourceClassId, action: entry.action, ...(entry.action === "PROMOTE" ? { destinationClassId: entry.destinationClassId } : {}) }))
      .sort((a: any, b: any) => a.sourceClassId - b.sourceClassId),
    decisions: decisions
      .map((entry: any) => ({ studentId: entry.studentId, action: entry.action, ...(needsClass(entry.action) ? { destinationClassId: entry.destinationClassId } : {}), ...(reasonOf(entry) ? { reason: reasonOf(entry) } : {}) }))
      .sort((a: any, b: any) => a.studentId - b.studentId),
  };
}

/** What the screen needs to start: years, classes with a suggested next class, and pupils. Changes nothing. */
export async function rolloverOptions(client: any) {
  const [currentYear, classes, terms, students, completed, finished] = await Promise.all([
    currentAcademicYear(client),
    client.class.findMany({ where: { isArchived: false }, select: { id: true, name: true, _count: { select: { classSubjects: true } } }, orderBy: { name: "asc" } }),
    client.term.findMany({ where: { class: { isArchived: false } }, select: { name: true, academicYear: true, startDate: true, endDate: true, isActive: true, isLocked: true }, orderBy: [{ startDate: "asc" }, { id: "asc" }] }),
    client.student.findMany({ where: { isArchived: false, placementStatus: "ENROLLED" }, select: { id: true, firstName: true, lastName: true, admissionNo: true, classId: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }] }),
    client.academicRollover.findFirst({ where: { status: "COMPLETED" }, orderBy: { destinationYear: "desc" }, select: { id: true, sourceYear: true, destinationYear: true, completedAt: true } }),
    client.finishedAcademicYear.findMany({ select: { academicYear: true, finishedAt: true } }),
  ]);
  classes.sort(byGrade);
  const draft = currentYear ? await client.rolloverDraft.findUnique({ where: { sourceYear: currentYear }, select: { revision: true, plan: true, updatedAt: true, savedBy: { select: { name: true } } } }) : null;
  const groups = new Map<string, any>();
  for (const term of terms) {
    const key = `${term.academicYear}|${term.name}`;
    const group = groups.get(key) ?? { academicYear: term.academicYear, name: term.name, startDate: term.startDate, endDate: term.endDate, prepared: 0, open: 0, closed: 0 };
    group[termState(term).toLowerCase()] += 1;
    groups.set(key, group);
  }
  return {
    currentYear,
    nextYear: currentYear && /^\d{4}$/.test(currentYear) ? String(Number(currentYear) + 1) : null,
    classes: classes.map((entry: any) => ({
      id: entry.id, name: entry.name, subjects: entry._count.classSubjects,
      pupils: students.filter((student: any) => student.classId === entry.id).length,
      suggestion: suggestNextClass(entry, classes),
    })),
    terms: [...groups.values()],
    students,
    completed,
    held: completed ? await heldPupils(client, completed.destinationYear) : [],
    moved: completed ? await movedPupils(client, completed) : [],
    graduates: await finishedPupils(client, "GRADUATED"),
    leavers: await finishedPupils(client, "LEFT"),
    draft,
    finished,
  };
}

async function inspect(tx: any, plan: RolloverPlan) {
  const classes = await tx.class.findMany({ where: { isArchived: false }, select: { id: true, name: true }, orderBy: { id: "asc" } });
  const students = await tx.student.findMany({
    where: { isArchived: false, placementStatus: "ENROLLED" },
    select: { ...yearPupilSelect, firstName: true, lastName: true, class: { select: { id: true, name: true } } },
    orderBy: { id: "asc" },
  });
  const destinationTerms = await tx.term.findMany({ where: { academicYear: plan.destinationYear }, select: { classId: true } });
  const finished = await tx.academicRollover.findFirst({ where: { status: "COMPLETED", OR: [{ sourceYear: plan.sourceYear }, { destinationYear: plan.destinationYear }] }, select: { id: true } });
  const current = await currentAcademicYear(tx);
  const opened = await openedByRollover(tx, plan.sourceYear);
  const errors: string[] = [];
  if (finished) errors.push(`Pupils have already moved from ${plan.sourceYear} to ${plan.destinationYear}. Place any held pupils one at a time.`);
  // Straight after one move, a second one would carry everyone up twice.
  const unopened = await tx.term.findFirst({ where: { academicYear: plan.sourceYear, isActive: false, isLocked: false, class: { isArchived: false } }, orderBy: { startDate: "asc" }, select: { name: true } });
  if (unopened) errors.push(`${unopened.name} ${plan.sourceYear} has not been opened yet, so it is too early to move pupils out of ${plan.sourceYear}`);
  if (!finished && current !== plan.sourceYear) errors.push(`The school is working in ${current ?? "no year yet"}, not ${plan.sourceYear}`);

  const className = new Map<number, string>(classes.map((entry: any) => [entry.id, entry.name]));
  const choices = new Map(plan.classes.map((entry) => [entry.sourceClassId, entry]));
  const decisions = new Map(plan.decisions.map((entry) => [entry.studentId, entry]));
  const prepared = new Set<number>(destinationTerms.map((term: any) => term.classId));
  const eligible = new Set(students.map((student: any) => student.id));
  if (plan.decisions.some((entry) => !eligible.has(entry.studentId))) errors.push("A decision names someone who is not a current pupil. Refresh the list.");
  if ([...plan.classes, ...plan.decisions].some((entry) => entry.destinationClassId && !className.has(entry.destinationClassId))) errors.push("A chosen next class is archived or missing. Choose another.");

  const evidence = await pupilsWithRecords(tx, plan.sourceYear);
  const classesWithEvidence = new Set(students.filter((student: any) => evidence.has(student.id)).map((student: any) => student.classId));
  const rows: RolloverRow[] = [];
  for (const student of students) {
    const enrollments = student.classEnrollments.filter((entry: any) => entry.status === "CURRENT");
    const decision = decisions.get(student.id);
    const choice = student.classId ? choices.get(student.classId) : undefined;
    const base = { studentId: student.id, name: fullName(student), sourceClassId: student.classId, sourceClassName: student.class?.name ?? null, enrollmentId: enrollments[0]?.id ?? null, verified: true, notes: [] as string[] };
    const hold = (reason: string, verified = true) => rows.push({ ...base, verified, action: "HOLD", destinationClassId: null, destinationClassName: null, reason });
    const go = (action: PupilAction, destinationClassId: number | null, reason: string) =>
      rows.push({ ...base, action, destinationClassId, destinationClassName: destinationClassId ? className.get(destinationClassId) ?? null : null, reason });

    // A pupil whose own records disagree cannot be settled by a choice on this screen.
    if (!student.classId || !student.class) { hold("No class is recorded for this pupil", false); continue; }
    if (enrollments.length !== 1 || enrollments[0].classId !== student.classId) { hold("The class record and the enrollment record do not agree", false); continue; }
    if (classInYear(student, plan.sourceYear, opened) !== student.classId) { hold(`Not recorded in this class for ${plan.sourceYear}`, false); continue; }

    if (decision) {
      const to = decision.destinationClassId ?? null;
      const usual = suggestNextClass(student.class, classes).destinationClassId;
      if (decision.action === "HOLD") hold(decision.reason || "Held by the administrator");
      else if (decision.action === "PROMOTE" && to === student.classId) hold("Staying in the same class is a repeat. Choose Repeat and give the reason.");
      else if (decision.action === "PROMOTE" && !decision.reason && to !== choice?.destinationClassId && to !== usual) hold("Give a reason for moving this pupil to a class that is not the usual next one");
      else if (decision.action === "REPEAT" && to !== student.classId && classLevel(className.get(to!) ?? "")?.level !== classLevel(student.class.name)?.level) hold("The class chosen for repeating is not this pupil's present grade. Choose again.");
      else go(decision.action, to, decision.reason || "Decided by the administrator");
    } else if (!choice) hold("No next class has been chosen for this class");
    else if (choice.action === "HOLD") hold("The whole class is held");
    else if (!evidence.has(student.id) && classesWithEvidence.has(student.classId)) hold(`No mark, register or report card in ${plan.sourceYear}. Check whether this pupil is still at the school.`);
    else if (choice.action === "GRADUATE") go("GRADUATE", null, "Last grade");
    else if (choice.destinationClassId === student.classId) hold("The next class is the same as the present class");
    else go("PROMOTE", choice.destinationClassId!, "Next class");
  }
  if (!rows.length) errors.push("There are no current pupils to move");
  const destinationIds = [...new Set(rows.flatMap((row) => (row.destinationClassId ? [row.destinationClassId] : [])))];
  for (const classId of destinationIds) if (className.has(classId) && !prepared.has(classId)) errors.push(`Prepare ${plan.destinationYear} for ${className.get(classId)} first`);

  // Only what decides where a pupil goes. Saving a mark or a register never makes a preview out of date.
  const placements = students.map((student: any) => [student.id, student.classId, student.classEnrollments.map((entry: any) => [entry.id, entry.classId, entry.academicYear, entry.status]).sort((a: any, b: any) => a[0] - b[0])]);
  const hash = digest({ placements, classes, prepared: [...prepared].sort((a, b) => a - b), finished });
  return { hash, rows, errors: [...new Set(errors)], destinationIds, className };
}

const yearRange = (year: string) => ({ gte: new Date(`${year}-01-01T00:00:00.000Z`), lt: new Date(`${Number(year) + 1}-01-01T00:00:00.000Z`) });

async function pupilsWithRecords(tx: any, year: string) {
  const term = { academicYear: year };
  const pupils = await tx.student.findMany({
    where: { isArchived: false, OR: [
      { scores: { some: { assignment: { term } } } },
      { assessmentScores: { some: { assessment: { term } } } },
      { grades: { some: { term } } },
      { reportCards: { some: { term } } },
      { attendanceEntries: { some: { session: { OR: [{ term }, { termId: null, date: yearRange(year) }] } } } },
    ] },
    select: { id: true },
  });
  return new Set<number>(pupils.map((pupil: any) => pupil.id));
}

/** Unfinished work in the old year. None of it stops anything. Adds a short note to each pupil it concerns. */
async function reminders(tx: any, year: string, rows: RolloverRow[], destinationIds: number[], className: Map<number, string>) {
  const term = { academicYear: year };
  const studentId = { in: rows.map((row) => row.studentId) };
  const terms = await tx.term.findMany({ where: term, select: { id: true, isActive: true, isLocked: true } });
  const openTerms = terms.filter((entry: any) => termState(entry) === "OPEN").length;
  const inTerm = await tx.attendanceSession.count({ where: { status: "DRAFT", term } });
  const outsideTerm = await tx.attendanceSession.count({ where: { status: "DRAFT", termId: null, date: yearRange(year) } });
  const reviews = await tx.gradeContributionScope.count({ where: { mode: "REVIEWING", termId: { in: terms.map((entry: any) => entry.id) } } });
  const assignments = await tx.assignment.findMany({ where: { term, weight: { not: 0 }, gradeContributionStatus: { not: "EXCLUDED" } }, select: { id: true, term: { select: { classId: true } } } });
  const scores = await tx.score.findMany({ where: { studentId, assignment: { term } }, select: { studentId: true, assignmentId: true } });
  const cards = await tx.reportCard.findMany({ where: { studentId, term, status: "PUBLISHED" }, select: { studentId: true } });
  const subjects = await tx.classSubject.findMany({ where: { classId: { in: destinationIds }, subject: { isArchived: false } }, select: { classId: true, subjectId: true, subject: { select: { name: true } } } });
  const teaching = await tx.teacherSubject.findMany({ where: { classId: { in: destinationIds }, isActive: true, teacher: { isActive: true, isArchived: false } }, select: { classId: true, subjectId: true } });

  const work = new Map<number, number[]>();
  for (const item of assignments) work.set(item.term.classId, [...(work.get(item.term.classId) ?? []), item.id]);
  const marked = new Map<number, Set<number>>();
  for (const score of scores) marked.set(score.studentId, (marked.get(score.studentId) ?? new Set<number>()).add(score.assignmentId));
  const published = new Set(cards.map((card: any) => card.studentId));
  let missingMarks = 0, pupilsMissingMarks = 0, withoutCard = 0;
  for (const row of rows) {
    const missing = (work.get(row.sourceClassId ?? 0) ?? []).filter((id) => !marked.get(row.studentId)?.has(id)).length;
    if (missing) { missingMarks += missing; pupilsMissingMarks += 1; row.notes.push(`${missing} ${missing === 1 ? "mark" : "marks"} missing in ${year}`); }
    if (marked.has(row.studentId) && !published.has(row.studentId)) { withoutCard += 1; row.notes.push(`No published ${year} report card`); }
  }
  const untaught = subjects.filter((entry: any) => !teaching.some((grant: any) => grant.classId === entry.classId && grant.subjectId === entry.subjectId));
  const registers = inTerm + outsideTerm;
  const list: string[] = [];
  if (openTerms) list.push(`Class terms of ${year} still open: ${openTerms}. They can stay open and be finished after pupils move.`);
  if (registers) list.push(`Registers of ${year} not submitted: ${registers}${outsideTerm ? ` (${outsideTerm} outside any term)` : ""}.`);
  if (missingMarks) list.push(`Marks of ${year} missing: ${missingMarks}, for ${pupilsMissingMarks} pupils.`);
  if (withoutCard) list.push(`Pupils with marks but no published ${year} report card: ${withoutCard}.`);
  if (reviews) list.push(`Subjects of ${year} where the choice of counted assignments is still under review: ${reviews}.`);
  if (untaught.length) list.push(`No active teacher for: ${untaught.map((entry: any) => `${className.get(entry.classId)} ${entry.subject.name}`).join(", ")}.`);
  return { list, counts: { openTerms, unsubmittedRegisters: registers, missingMarks, pupilsMissingMarks, pupilsWithoutPublishedCard: withoutCard, subjectsUnderReview: reviews, subjectsWithoutTeacher: untaught.length } };
}

function summarize(rows: RolloverRow[]) {
  const counts: Record<PupilAction, number> = { PROMOTE: 0, REPEAT: 0, GRADUATE: 0, LEAVE: 0, HOLD: 0 };
  const byClass = new Map<number, { classId: number; className: string; incoming: number }>();
  for (const row of rows) {
    counts[row.action] += 1;
    if (!row.destinationClassId) continue;
    const entry = byClass.get(row.destinationClassId) ?? { classId: row.destinationClassId, className: row.destinationClassName ?? "", incoming: 0 };
    entry.incoming += 1;
    byClass.set(row.destinationClassId, entry);
  }
  return {
    total: rows.length, moving: rows.length - counts.HOLD, counts,
    destinations: [...byClass.values()].sort((a, b) => byGrade({ name: a.className }, { name: b.className })),
  };
}

export async function previewRollover(client: any, actorId: number, commandId: unknown, raw: unknown) {
  if (typeof commandId !== "string" || !/^[a-zA-Z0-9-]{16,80}$/.test(commandId)) throw rolloverError("This preview has no identifier. Refresh the page.");
  const plan = normalize(raw), intentHash = digest(plan);
  return client.$transaction(async (tx: any) => {
    await requireAdmin(tx, actorId);
    const existing = await tx.academicRollover.findUnique({ where: { id: commandId } });
    if (existing) {
      if (existing.intentHash !== intentHash || existing.actorId !== actorId) throw rolloverError("This preview belongs to a different plan or administrator", 409);
      return existing;
    }
    const { hash, rows, errors, destinationIds, className } = await inspect(tx, plan);
    const unfinished = await reminders(tx, plan.sourceYear, rows, destinationIds, className);
    const preview = { ...summarize(rows), rows, errors, reminders: unfinished.list, unfinished: unfinished.counts, confirmation: rolloverConfirmation(plan.sourceYear, plan.destinationYear) };
    return tx.academicRollover.create({ data: { id: commandId, actorId, sourceYear: plan.sourceYear, destinationYear: plan.destinationYear, intentHash, previewHash: hash, plan, preview } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10_000, timeout: 60_000 });
}

/** The administrator repeats the numbers shown in the preview, so nobody confirms without seeing them. */
export type Acknowledged = { moving: number; graduating: number; held: number };
type Confirmation = { previewHash: unknown; confirmation: unknown; acknowledged?: Acknowledged };

export async function executeRollover(client: any, actorId: number, id: string, input: Confirmation, test: { failAtStep?: number } = {}) {
  for (let attempt = 1; ; attempt++) try {
    let step = 0;
    const checkpoint = () => { if (++step === test.failAtStep) throw rolloverError("Injected test failure", 503); };
    return await client.$transaction(async (tx: any) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ROLLOVER_LOCK})`;
      await requireAdmin(tx, actorId);
      const op = await tx.academicRollover.findUnique({ where: { id } });
      if (!op) throw rolloverError("Preview not found", 404);
      if (op.actorId !== actorId) throw rolloverError("Only the administrator who made this preview can confirm it", 403);
      if (op.previewHash !== input.previewHash) throw rolloverError("This is not the preview you looked at. Make a new one.", 409);
      const phrase = rolloverConfirmation(op.sourceYear, op.destinationYear);
      if (input.confirmation !== phrase) throw rolloverError(`Type ${phrase} to confirm`);
      if (op.status === "COMPLETED") return op;
      const plan = op.plan as RolloverPlan;
      if (!Array.isArray(plan.classes)) throw rolloverError("This preview was made by an older version. Make a new one.", 409);

      const now = await inspect(tx, plan);
      if (now.errors.length) throw rolloverError(now.errors.join(". "), 409);
      if (now.hash !== op.previewHash) throw rolloverError("Pupils or classes changed since this preview. Nothing was moved. Make a new preview.", 409);
      // The frozen preview is what the administrator approved, so exactly that happens.
      const preview = op.preview as any;
      const rows = preview.rows as RolloverRow[];
      const seen = input.acknowledged;
      if (!seen || seen.moving !== preview.moving || seen.graduating !== preview.counts.GRADUATE || seen.held !== preview.counts.HOLD) throw rolloverError("Confirm the numbers of pupils moving, graduating and held", 409);
      if (!preview.moving) throw rolloverError("Every pupil is held, so there is nobody to move", 409);

      const at = new Date();
      const moving = rows.filter((row) => row.action !== "HOLD");
      const placed = moving.filter((row) => row.destinationClassId);
      await freezeTeaching(tx, plan.sourceYear);
      checkpoint();
      // Record the year on each verified present enrollment. Older enrollments with no year are left as they are.
      await tx.studentClassEnrollment.updateMany({ where: { id: { in: rows.filter((row) => row.verified).map((row) => row.enrollmentId) }, academicYear: null }, data: { academicYear: plan.sourceYear } });
      checkpoint();
      const closed = await tx.studentClassEnrollment.updateMany({ where: { id: { in: moving.map((row) => row.enrollmentId) }, status: "CURRENT" }, data: { status: "HISTORICAL", endedAt: at } });
      if (closed.count !== moving.length) throw rolloverError("An enrollment changed during the move. Nothing was moved.", 409);
      checkpoint();
      await tx.studentClassEnrollment.createMany({
        data: placed.map((row) => ({ studentId: row.studentId, classId: row.destinationClassId, classNameSnapshot: now.className.get(row.destinationClassId!)!, academicYear: plan.destinationYear, startedAt: at, status: "CURRENT", source: `ROLLOVER:${id}` })),
      });
      checkpoint();
      for (const classId of new Set(placed.map((row) => row.destinationClassId))) {
        await tx.student.updateMany({ where: { id: { in: placed.filter((row) => row.destinationClassId === classId).map((row) => row.studentId) } }, data: { classId } });
        checkpoint();
      }
      for (const [action, placementStatus] of [["GRADUATE", "GRADUATED"], ["LEAVE", "LEFT"]]) {
        await tx.student.updateMany({ where: { id: { in: moving.filter((row) => row.action === action).map((row) => row.studentId) } }, data: { classId: null, placementStatus } });
      }
      const result = { total: preview.total, moving: preview.moving, counts: preview.counts, destinations: preview.destinations, heldStudentIds: rows.filter((row) => row.action === "HOLD").map((row) => row.studentId) };
      await tx.auditLog.create({ data: { actorUserId: String(actorId), actorRole: "ADMIN", action: "USER_UPDATED", entityType: "AcademicRollover", entityId: id, metadata: { event: "PUPILS_MOVED", sourceYear: op.sourceYear, destinationYear: op.destinationYear, counts: preview.counts } } });
      return tx.academicRollover.update({ where: { id }, data: { status: "COMPLETED", result, completedAt: at } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 60_000 });
  } catch (error: any) {
    if (error.code === "P2034" && attempt < 4) continue;
    if (["P2002", "P2034"].includes(error.code)) throw rolloverError("Another change happened at the same moment. Nothing was moved. Try again.", 409);
    throw error;
  }
}

/** Keeps who taught each old-year assignment, so a new teacher next year does not gain last year's records. */
async function freezeTeaching(tx: any, year: string) {
  const work = await tx.assignment.findMany({ where: { term: { academicYear: year } }, distinct: ["termId", "teacherSubjectId"], select: { termId: true, teacherSubjectId: true, teacherSubject: { select: { teacherId: true, classId: true, subjectId: true } } } });
  await tx.academicTeachingAssignment.createMany({ data: work.map((item: any) => ({ termId: item.termId, teacherSubjectId: item.teacherSubjectId, ...item.teacherSubject })), skipDuplicates: true });
}

/** Pupils the move left behind: still enrolled, with no enrollment in the new year. */
export async function heldPupils(client: any, destinationYear: string) {
  const pupils = await client.student.findMany({
    where: { isArchived: false, placementStatus: "ENROLLED", classEnrollments: { none: { academicYear: destinationYear } } },
    select: { id: true, firstName: true, lastName: true, admissionNo: true, class: { select: { id: true, name: true } } },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
  });
  const classes = await client.class.findMany({ where: { isArchived: false }, select: { id: true, name: true } });
  return pupils.map((pupil: any) => ({ studentId: pupil.id, name: fullName(pupil), admissionNo: pupil.admissionNo, class: pupil.class, suggestion: pupil.class ? suggestNextClass(pupil.class, classes) : null }));
}

/** Places one pupil after the move: someone held, or someone wrongly marked as graduating or leaving. */
export async function placePupil(client: any, actorId: number, raw: any) {
  const studentId = Number(raw?.studentId), action = raw?.action as PupilAction;
  const destinationClassId = raw?.destinationClassId ? Number(raw.destinationClassId) : null;
  const reason = String(raw?.reason ?? "").trim().slice(0, 300);
  if (!positive(studentId) || !["PROMOTE", "REPEAT", "GRADUATE", "LEAVE"].includes(action) || (needsClass(action) && !positive(destinationClassId))) throw rolloverError("Choose the pupil, the decision and the class");
  if (!reason) throw rolloverError("Give the reason for this placement");
  try {
    return await client.$transaction(async (tx: any) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ROLLOVER_LOCK})`;
      await requireAdmin(tx, actorId);
      const op = await tx.academicRollover.findFirst({ where: { status: "COMPLETED" }, orderBy: { destinationYear: "desc" } });
      if (!op) throw rolloverError("Pupils have not moved to a new year yet. Use the preview.", 409);
      const student = await tx.student.findFirst({ where: { id: studentId, isArchived: false }, select: yearPupilSelect });
      if (!student) throw rolloverError("Pupil not found", 404);
      if (student.classEnrollments.some((entry: any) => entry.academicYear === op.destinationYear)) throw rolloverError(`This pupil already has a class in ${op.destinationYear}. Use Edit Student to change it.`, 409);
      if (student.placementStatus !== "ENROLLED" && !needsClass(action)) throw rolloverError("This pupil has already graduated or left", 409);
      const destination = needsClass(action)
        ? await tx.class.findFirst({ where: { id: destinationClassId, isArchived: false, terms: { some: { academicYear: op.destinationYear } } }, select: { id: true, name: true } })
        : null;
      if (needsClass(action) && !destination) throw rolloverError(`Choose an active class that is prepared for ${op.destinationYear}`, 409);
      const at = new Date();
      await tx.studentClassEnrollment.updateMany({ where: { studentId, status: "CURRENT" }, data: { status: "HISTORICAL", endedAt: at } });
      if (destination) await tx.studentClassEnrollment.create({ data: { studentId, classId: destination.id, classNameSnapshot: destination.name, academicYear: op.destinationYear, startedAt: at, status: "CURRENT", source: `ROLLOVER_PLACED:${op.id}` } });
      await tx.student.update({ where: { id: studentId }, data: { classId: destination?.id ?? null, placementStatus: action === "GRADUATE" ? "GRADUATED" : action === "LEAVE" ? "LEFT" : "ENROLLED" } });
      await tx.auditLog.create({ data: { actorUserId: String(actorId), actorRole: "ADMIN", action: "USER_UPDATED", entityType: "AcademicRollover", entityId: op.id, metadata: { event: "PUPIL_PLACED", studentId, action, destinationClassId: destination?.id ?? null, destinationYear: op.destinationYear, reason } } });
      return { studentId, action, className: destination?.name ?? null, academicYear: op.destinationYear };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 30_000 });
  } catch (error: any) {
    if (["P2002", "P2034"].includes(error.code)) throw rolloverError("This pupil was changed at the same moment. Nothing was saved. Refresh and check.", 409);
    throw error;
  }
}

/** Choices made before the move, kept so that closing the page or using another computer loses nothing. */
export async function saveDraft(client: any, actorId: number, raw: any) {
  const sourceYear = String(raw?.sourceYear ?? ""), expected = raw?.revision ?? null;
  const choices = raw?.plan?.choices, decisions = raw?.plan?.decisions;
  const plain = (value: any) => value && typeof value === "object" && !Array.isArray(value);
  if (!/^\d{4}$/.test(sourceYear) || !plain(choices) || !plain(decisions)) throw rolloverError("These choices could not be read. Refresh the page.");
  return client.$transaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ROLLOVER_LOCK})`;
    await requireAdmin(tx, actorId);
    if (sourceYear !== (await currentAcademicYear(tx))) throw rolloverError(`The school is no longer working in ${sourceYear}. Refresh the page.`, 409);
    const existing = await tx.rolloverDraft.findUnique({ where: { sourceYear }, select: { revision: true, savedBy: { select: { name: true } } } });
    if ((existing?.revision ?? null) !== expected) throw rolloverError(`${existing?.savedBy.name ?? "Another administrator"} changed these choices somewhere else. Refresh the page to see them.`, 409);
    const data = { plan: { choices, decisions }, savedById: actorId, updatedAt: new Date(), revision: (existing?.revision ?? 0) + 1 };
    return tx.rolloverDraft.upsert({ where: { sourceYear }, create: { sourceYear, ...data }, update: data, select: { revision: true, updatedAt: true } });
  }, { maxWait: 10_000, timeout: 30_000 });
}

/** Pupils with a class in the new year, with last year's class beside it, so a repeater found late can be put back. */
export async function movedPupils(client: any, op: { sourceYear: string; destinationYear: string }) {
  const years = { in: [op.sourceYear, op.destinationYear] };
  const pupils = await client.student.findMany({
    where: { isArchived: false, placementStatus: "ENROLLED", classEnrollments: { some: { academicYear: op.destinationYear, status: "CURRENT" } } },
    select: { id: true, firstName: true, lastName: true, admissionNo: true, classEnrollments: { where: { academicYear: years }, select: { id: true, classId: true, classNameSnapshot: true, academicYear: true, status: true }, orderBy: { id: "desc" } } },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
  });
  return pupils.flatMap((pupil: any) => {
    const before = pupil.classEnrollments.find((entry: any) => entry.academicYear === op.sourceYear);
    const now = pupil.classEnrollments.find((entry: any) => entry.status === "CURRENT");
    if (!before?.classId || !now) return [];
    return [{ studentId: pupil.id, name: fullName(pupil), admissionNo: pupil.admissionNo, fromClassId: before.classId, fromClassName: before.classNameSnapshot, classId: now.classId, className: now.classNameSnapshot, repeating: before.classId === now.classId }];
  });
}

/** After the move: puts pupils back in the class they were in last year, and records it as repeating. Last year is not touched. */
export async function repeatAfterMove(client: any, actorId: number, raw: any) {
  const studentIds: number[] = Array.isArray(raw?.studentIds) ? [...new Set<number>(raw.studentIds)] : [];
  const reason = String(raw?.reason ?? "").trim().slice(0, 300);
  if (!studentIds.length || studentIds.length > 500 || !studentIds.every(positive)) throw rolloverError("Choose the pupils who are repeating");
  if (!reason) throw rolloverError("Give the reason these pupils are repeating");
  try {
    return await client.$transaction(async (tx: any) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ROLLOVER_LOCK})`;
      await requireAdmin(tx, actorId);
      const op = await tx.academicRollover.findFirst({ where: { status: "COMPLETED" }, orderBy: { destinationYear: "desc" } });
      if (!op) throw rolloverError("Pupils have not moved to a new year yet. Mark repeaters before the preview.", 409);
      const moved = new Map<number, any>((await movedPupils(tx, op)).map((pupil: any) => [pupil.studentId, pupil]));
      const pupils = studentIds.map((id) => moved.get(id));
      if (pupils.some((pupil) => !pupil)) throw rolloverError(`One of these pupils has no class in both ${op.sourceYear} and ${op.destinationYear}. Nothing was changed. Refresh the list.`, 409);
      const already = pupils.filter((pupil) => pupil.repeating);
      if (already.length) throw rolloverError(`Already repeating: ${already.map((pupil) => pupil.name).join(", ")}. Nothing was changed.`, 409);
      const open = new Map<number, string>((await tx.class.findMany({ where: { id: { in: pupils.map((pupil) => pupil.fromClassId) }, isArchived: false, terms: { some: { academicYear: op.destinationYear } } }, select: { id: true, name: true } })).map((entry: any) => [entry.id, entry.name]));
      const missing = pupils.find((pupil) => !open.has(pupil.fromClassId));
      if (missing) throw rolloverError(`${missing.fromClassName} is not an active class prepared for ${op.destinationYear}`, 409);
      const at = new Date();
      for (const pupil of pupils) {
        await tx.studentClassEnrollment.updateMany({ where: { studentId: pupil.studentId, status: "CURRENT" }, data: { status: "HISTORICAL", endedAt: at, source: `${REPLACED_BY_REPEAT}:${op.id}` } });
        await tx.studentClassEnrollment.create({ data: { studentId: pupil.studentId, classId: pupil.fromClassId, classNameSnapshot: open.get(pupil.fromClassId)!, academicYear: op.destinationYear, startedAt: at, status: "CURRENT", source: `ROLLOVER_REPEAT:${op.id}` } });
        await tx.student.update({ where: { id: pupil.studentId }, data: { classId: pupil.fromClassId } });
      }
      await tx.auditLog.create({ data: { actorUserId: String(actorId), actorRole: "ADMIN", action: "USER_UPDATED", entityType: "AcademicRollover", entityId: op.id, metadata: { event: "PUPILS_REPEATING", studentIds, destinationYear: op.destinationYear, reason } } });
      return { changed: pupils.length, academicYear: op.destinationYear };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 60_000 });
  } catch (error: any) {
    if (["P2002", "P2034"].includes(error.code)) throw rolloverError("These pupils were changed at the same moment. Nothing was saved. Refresh and check.", 409);
    throw error;
  }
}

/** Everyone who graduated or left, with the year and class they finished in. Their accounts and records stay. */
export async function finishedPupils(client: any, placementStatus: "GRADUATED" | "LEFT") {
  const pupils = await client.student.findMany({
    where: { placementStatus },
    select: { id: true, firstName: true, lastName: true, admissionNo: true, isArchived: true, classEnrollments: { select: { classNameSnapshot: true, academicYear: true }, orderBy: { id: "desc" }, take: 1 } },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
  });
  return pupils.map((pupil: any) => ({ studentId: pupil.id, name: fullName(pupil), admissionNo: pupil.admissionNo, isArchived: pupil.isArchived, year: pupil.classEnrollments[0]?.academicYear ?? null, className: pupil.classEnrollments[0]?.classNameSnapshot ?? null }));
}
