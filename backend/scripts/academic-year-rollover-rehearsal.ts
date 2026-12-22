/* Rehearsal on a private local copy. Prints counts only, never a pupil's details. */
import { createHash, randomUUID } from "node:crypto";
import { prisma } from "../src/prisma/client";
import { executeRollover, heldPupils, placePupil, previewRollover, rolloverOptions } from "../src/services/academicRollover.service";
import { finishYear, prepareYear, previewFinish, setTermOpen } from "../src/services/academicYear.service";
import { loadStudentTerms } from "../src/services/studentRecords.service";
import { pupilsInClassYear } from "../src/services/yearEnrollment.service";

const url = process.env.DATABASE_URL ?? "";
if (!/@127\.0\.0\.1:55498\/grop_rehearsal_20261222$/.test(url)) throw new Error("Not the private copy");
const db: any = prisma;
const out: Record<string, any> = {};
const tables = async () => (await db.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1`)).map((r: any) => r.tablename as string);
const counts = async () => Object.fromEntries(await Promise.all((await tables()).map(async (t) => [t, (await db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "${t}"`))[0].n])));
const RECORDS = ["Assignment", "Score", "Grade", "ReportCard", "ReportCardSubjectEntry", "ReportComment", "Transcript", "TranscriptEntry", "AttendanceSession", "AttendanceEntry", "Discipline", "Assessment", "AssessmentScore", "GradeContributionScope", "StudentGradeRelease", "CombinedAssignment", "CombinedAssignmentChild", "Fee", "Sponsorship", "Parent", "ParentStudent", "Subject", "ClassSubject", "TeacherSubject", "User"];
const prints = async () => {
  const have = new Set(await tables()); const res: Record<string, string> = {};
  for (const t of RECORDS.filter((t) => have.has(t))) res[t] = createHash("sha256").update(JSON.stringify(await db.$queryRawUnsafe(`SELECT md5(string_agg(md5(x::text), '' ORDER BY md5(x::text))) AS h FROM "${t}" x`))).digest("hex").slice(0, 12);
  // Pupils without the class they sit in now, terms without their open or closed state, old enrollments without status and end date.
  res.StudentIdentity = (await db.$queryRawUnsafe(`SELECT md5(string_agg(md5(row(id,"firstName","lastName","admissionNo",dob,"userId","isArchived")::text), '' ORDER BY id)) AS h FROM "Student"`))[0].h.slice(0, 12);
  res.Term2026 = (await db.$queryRawUnsafe(`SELECT md5(string_agg(md5(row(id,name,"startDate","endDate","academicYear","classId")::text), '' ORDER BY id)) AS h FROM "Term" WHERE "academicYear"='2026'`))[0].h.slice(0, 12);
  res.OldEnrollments = (await db.$queryRawUnsafe(`SELECT md5(string_agg(md5(row(id,"studentId","classId","classNameSnapshot","startedAt")::text), '' ORDER BY id)) AS h FROM "StudentClassEnrollment" WHERE id <= ${out.lastEnrollment}`))[0].h.slice(0, 12);
  return res;
};
const same = (a: any, b: any) => Object.keys(a).filter((k) => a[k] !== b[k]);

(async () => {
  const admin = await db.user.findFirstOrThrow({ where: { role: "ADMIN", isActive: true, isArchived: false }, orderBy: { id: "asc" }, select: { id: true } });
  out.lastEnrollment = (await db.studentClassEnrollment.aggregate({ _max: { id: true } }))._max.id;
  const c0 = await counts(), p0 = await prints();
  const options = await rolloverOptions(db);
  out.years = [options.currentYear, options.nextYear];
  out.classSuggestions = options.classes.map((c: any) => `${c.name}: ${c.pupils} -> ${c.suggestion.action}${c.suggestion.destinationClassId ? " " + options.classes.find((x: any) => x.id === c.suggestion.destinationClassId)?.name : ""}`);
  const roster26: Record<number, number[]> = {};
  for (const c of options.classes) roster26[c.id] = (await pupilsInClassYear(db, c.id, "2026")).map((p: any) => p.id);

  const terms = [{ name: "Term 1", startDate: "2027-01-05", endDate: "2027-04-02" }, { name: "Term 2", startDate: "2027-04-26", endDate: "2027-07-30" }, { name: "Term 3", startDate: "2027-08-23", endDate: "2027-10-29" }];
  let t = Date.now();
  out.prepare = await prepareYear(db, admin.id, { academicYear: "2027", terms, confirmation: "PREPARE 2027" });
  out.prepareMs = Date.now() - t;
  const plan = { sourceYear: "2026", destinationYear: "2027", decisions: [], classes: options.classes.map((c: any) => c.suggestion.action === "PROMOTE" ? { sourceClassId: c.id, action: "PROMOTE", destinationClassId: c.suggestion.destinationClassId } : c.suggestion.action === "GRADUATE" ? { sourceClassId: c.id, action: "GRADUATE" } : { sourceClassId: c.id, action: "HOLD" }) };
  const op: any = await previewRollover(db, admin.id, randomUUID(), plan);
  const pv = op.preview;
  out.preview = { total: pv.total, moving: pv.moving, counts: pv.counts, errors: pv.errors, reminders: pv.reminders, heldReasons: Object.entries(pv.rows.filter((r: any) => r.action === "HOLD").reduce((m: any, r: any) => ({ ...m, [`${r.sourceClassName}: ${r.reason}`]: (m[`${r.sourceClassName}: ${r.reason}`] ?? 0) + 1 }), {})) };
  out.unchangedByPreview = same(c0, await counts()).filter((k) => !["AcademicRollover", "Term", "TeachingGroupPeriod", "TeachingGroupTerm", "AuditLog"].includes(k));
  if (pv.errors.length) throw new Error("Preview errors");
  t = Date.now();
  const ack = { previewHash: op.previewHash, confirmation: pv.confirmation, acknowledged: { moving: pv.moving, graduating: pv.counts.GRADUATE, held: pv.counts.HOLD } };
  const done = await Promise.allSettled([1, 2].map(() => executeRollover(db, admin.id, op.id, ack)));
  out.moveMs = Date.now() - t;
  out.twoConfirmations = done.map((d: any) => d.status === "fulfilled" ? d.value.status : d.reason.message);

  const cur = await db.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "Student" s WHERE NOT s."isArchived" AND (SELECT count(*) FROM "StudentClassEnrollment" e WHERE e."studentId"=s.id AND e.status='CURRENT') > 1) AS "twoCurrent", (SELECT count(*)::int FROM "StudentClassEnrollment" WHERE "academicYear"='2027') AS "in2027", (SELECT count(*)::int FROM (SELECT "studentId" FROM "StudentClassEnrollment" WHERE "academicYear"='2027' GROUP BY 1 HAVING count(*)>1) d) AS "twice2027", (SELECT count(*)::int FROM "Student" WHERE "placementStatus"='GRADUATED') AS graduated, (SELECT count(*)::int FROM "Student" WHERE "classId" IS NOT NULL AND NOT "isArchived" AND "placementStatus"='ENROLLED') AS "withClass"`);
  out.afterMove = cur[0];
  out.after2027ByClass = Object.fromEntries(await Promise.all(options.classes.map(async (c: any) => [c.name, (await pupilsInClassYear(db, c.id, "2027")).length])));
  out.rosters2026Same = (await Promise.all(options.classes.map(async (c: any) => JSON.stringify((await pupilsInClassYear(db, c.id, "2026")).map((p: any) => p.id)) === JSON.stringify(roster26[c.id])))).every(Boolean);
  const p1 = await prints(), c1 = await counts();
  out.recordsChangedByMove = same(p0, p1);
  out.tablesThatLostRows = Object.keys(c0).filter((k) => c1[k] < c0[k]);
  out.tablesThatGrew = Object.fromEntries(Object.keys(c1).filter((k) => c1[k] > (c0[k] ?? 0)).map((k) => [k, `${c0[k] ?? 0} -> ${c1[k]}`]));

  const held = await heldPupils(db, "2027");
  out.heldAfterMove = held.length;
  for (const h of held) await placePupil(db, admin.id, { studentId: h.studentId, action: h.suggestion?.action === "GRADUATE" ? "GRADUATE" : "PROMOTE", destinationClassId: h.suggestion?.destinationClassId, reason: "Rehearsal only" });
  out.heldAfterPlacing = (await heldPupils(db, "2027")).length;

  out.openTerm1 = await setTermOpen(db, admin.id, { academicYear: "2027", name: "Term 1", confirmation: "OPEN TERM 1 2027" }, true);
  out.closeTerm3 = await setTermOpen(db, admin.id, { academicYear: "2026", name: "Term 3", confirmation: "CLOSE TERM 3 2026" }, false).catch((e: any) => e.message);
  const check: any = await previewFinish(db, { academicYear: "2026" });
  out.finishCheck = { blockers: check.blockers, reminders: check.reminders };
  out.finished = await finishYear(db, admin.id, { academicYear: "2026", confirmation: "FINISH 2026", acknowledged: check.counts }).then((f: any) => f.academicYear, (e: any) => e.message);
  const tryChange = async (sql: string) => db.$executeRawUnsafe(sql).then(() => "CHANGED", (e: any) => /FINISHED_YEAR 2026/.test(e.message) ? "refused" : e.message.slice(0, 80));
  out.afterFinish = { score: await tryChange(`UPDATE "Score" SET score = score WHERE id = (SELECT min(id) FROM "Score")`), registerDelete: await tryChange(`DELETE FROM "AttendanceEntry" WHERE id = (SELECT min(id) FROM "AttendanceEntry")`), termDelete: await tryChange(`DELETE FROM "Term" WHERE "academicYear"='2026'`) };

  // Every pupil with 2026 records can still reach a 2026 term in the portal view.
  const pupils = await db.student.findMany({ where: { isArchived: false }, include: { class: true } });
  let reach = 0, withRecords = 0;
  for (const s of pupils) { const { terms: ts } = await loadStudentTerms(db, s); const has = await db.score.count({ where: { studentId: s.id } }) + await db.attendanceEntry.count({ where: { studentId: s.id, session: { termId: { not: null } } } }); if (has) { withRecords++; if (ts.some((x: any) => x.academicYear === "2026")) reach++; } }
  out.pupilsWithTermRecords = withRecords; out.ofWhomStillSee2026 = reach;
  const p2 = await prints(), c2 = await counts();
  out.recordsChangedByEnd = same(p0, p2);
  out.tablesThatLostRowsByEnd = Object.keys(c0).filter((k) => c2[k] < c0[k]);
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.log(JSON.stringify(out, null, 1)); console.error("FAILED", e.message); process.exitCode = 1; }).finally(() => db.$disconnect());
