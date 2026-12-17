import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { accessError } from "./accountAccess.service";
import { loadAuthoritativeReportResults } from "./authoritativeReport.service";
import { calculateCurrentAvailableGrade, calculateIncludedAssignments } from "./gradeContribution.service";
import { termRosterWhere } from "./historicalEnrollment.service";
import { pupilsInClassYear } from "./yearEnrollment.service";
import { generateReportCardsInTransaction } from "./reportCard.service";

/**
 * One administrator action per class and term. Each pupil is judged alone: a pupil is ready when every report
 * subject has a valid published grade or a complete set of marks. Existing grades and published cards are
 * never rewritten, so corrections the school has approved stay as they are.
 */
type Reason = { subject: string; reason: string };
type Pupil = { studentId: number; name: string; status: "READY" | "PUBLISHED" | "NOT_READY"; reasons: Reason[] };
type NewGrade = { studentId: number; subjectId: number; termId: number; total: number; average: number; contributionRevision: number | null };

const oneDecimal = (value: number) => Number(value.toFixed(1));

export async function listPublicationTerms(client: any) {
  const classes = await client.class.findMany({
    where: { isArchived: false },
    select: { id: true, name: true, terms: { where: { isActive: true, isLocked: false }, select: { id: true, name: true, academicYear: true }, orderBy: { startDate: "desc" } } },
    orderBy: { name: "asc" },
  });
  return { classes: classes.filter((entry: any) => entry.terms.length) };
}

async function evaluate(client: any, classId: number, termId: number) {
  if (![classId, termId].every((id) => Number.isSafeInteger(id) && id > 0)) throw accessError("Choose a class and term");
  const term = await client.term.findFirst({ where: { id: termId, classId }, include: { class: { select: { id: true, name: true, isArchived: true } } } });
  if (!term) throw accessError("This term does not belong to this class", 404);
  if (term.isLocked || !term.isActive || term.class.isArchived) throw accessError("This term is closed. Its published records are kept as they are.", 409);

  const students = await client.student.findMany({
    where: { isArchived: false, AND: [await termRosterWhere(client, classId, term)] },
    select: { id: true, firstName: true, lastName: true, classId: true },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
  });
  const studentIds = students.map((student: any) => student.id);
  const { classSubjects, resultsByStudent } = await loadAuthoritativeReportResults(client, { classId, termId, studentIds });
  const [grades, scopes, cards, assignments] = await Promise.all([
    client.grade.findMany({ where: { termId, studentId: { in: studentIds } }, select: { studentId: true, subjectId: true, total: true } }),
    client.gradeContributionScope.findMany({ where: { classId, termId }, select: { subjectId: true, mode: true, revision: true } }),
    client.reportCard.findMany({ where: { termId, studentId: { in: studentIds } }, select: { studentId: true, status: true } }),
    client.assignment.findMany({
      where: { termId, teacherSubject: { classId } },
      select: {
        id: true, title: true, weight: true, maxPoints: true, gradeContributionStatus: true, isLocked: true, teacherSubjectId: true,
        teacherSubject: { select: { subjectId: true } },
        scores: { where: { studentId: { in: studentIds } }, select: { studentId: true, score: true } },
      },
      orderBy: [{ position: "asc" }, { id: "asc" }],
    }),
  ]);
  const gradeKeys = new Set(grades.map((grade: any) => `${grade.studentId}:${grade.subjectId}`));
  const published = new Set(cards.filter((card: any) => card.status === "PUBLISHED").map((card: any) => card.studentId));
  const newGrades: NewGrade[] = [];

  const pupils: Pupil[] = students.map((student: any) => {
    const reasons: Reason[] = [];
    const own: NewGrade[] = [];
    for (const { subjectId, subject } of classSubjects as any[]) {
      const fail = (reason: string) => reasons.push({ subject: subject.name, reason });
      if (gradeKeys.has(`${student.id}:${subjectId}`)) {
        const result = resultsByStudent.get(student.id)?.find((entry: any) => entry.subjectId === subjectId);
        if (result?.needsRevalidation) fail("The marks no longer match the published grade. It is being reviewed.");
        continue;
      }
      const work = assignments.filter((item: any) => item.teacherSubject.subjectId === subjectId);
      if (!work.length) { fail("No assignments recorded"); continue; }
      const scope = scopes.find((entry: any) => entry.subjectId === subjectId);
      if (scope && scope.mode !== "ACTIVE") { fail("The choice of which assignments count is still under review"); continue; }
      if (!scope && new Set(work.map((item: any) => item.teacherSubjectId)).size > 1) { fail("More than one teacher has assignments here. Check which ones count."); continue; }

      const counted = scope ? work.filter((item: any) => item.gradeContributionStatus !== "EXCLUDED") : work;
      const missing = counted.filter((item: any) => Number(item.weight ?? 1) !== 0 && typeof item.scores.find((entry: any) => entry.studentId === student.id)?.score !== "number");
      if (missing.length) { fail(`No mark for ${missing.map((item: any) => item.title).join(", ")}`); continue; }
      const included = scope ? calculateIncludedAssignments(student.id, work) : null;
      const value = calculateCurrentAvailableGrade(student.id, work);
      // Reports check a published grade against all its marks, so the two sums must agree before publishing.
      if (value === null || (included && (included.status !== "COMPLETE" || oneDecimal(included.value) !== oneDecimal(value)))) {
        fail("The marks cannot be added up yet. Check the assignments for this subject.");
        continue;
      }
      const total = oneDecimal(value);
      own.push({ studentId: student.id, subjectId, termId, total, average: total / 100, contributionRevision: scope?.revision ?? null });
    }
    if (!classSubjects.length) reasons.push({ subject: "All subjects", reason: "This class has no subjects" });
    // A published card is kept as it is. Its grades are still listed if one is being reviewed.
    const status = published.has(student.id) ? "PUBLISHED" : reasons.length ? "NOT_READY" : "READY";
    if (status === "READY") newGrades.push(...own);
    return { studentId: student.id, name: `${student.firstName} ${student.lastName ?? ""}`.trim(), status, reasons };
  });

  const inClass: number[] = (await pupilsInClassYear(client, classId, term.academicYear)).map((student: any) => student.id);
  const publishedSubjects = new Set(newGrades.map((grade) => grade.subjectId));
  // Close an assignment once everyone in the class has a mark. Until then the missing marks can still be entered.
  const lockIds = assignments
    .filter((item: any) => !item.isLocked && publishedSubjects.has(item.teacherSubject.subjectId) && inClass.every((id: number) => item.scores.some((entry: any) => entry.studentId === id)))
    .map((item: any) => item.id);
  const readyIds = pupils.filter((pupil) => pupil.status === "READY").map((pupil) => pupil.studentId);
  const fingerprint = createHash("sha256").update(JSON.stringify([classId, termId, pupils, newGrades, lockIds])).digest("hex");
  return {
    newGrades, lockIds, readyIds,
    preview: { class: { id: classId, name: term.class.name }, term: { id: termId, name: term.name, academicYear: term.academicYear }, ready: readyIds.length, pupils, fingerprint },
  };
}

/** Changes nothing. */
export const previewResultPublication = async (client: any, classId: number, termId: number) => (await evaluate(client, classId, termId)).preview;

export async function publishResults(client: any, actorId: number, input: { classId: number; termId: number; fingerprint: unknown }) {
  if (typeof input.fingerprint !== "string" || !input.fingerprint) throw accessError("Look at the preview before publishing");
  try {
    return await client.$transaction(async (tx: any) => {
      const actor = await tx.user.findFirst({ where: { id: actorId, role: "ADMIN", isActive: true, isArchived: false }, select: { id: true } });
      if (!actor) throw accessError("Administrator authorization required", 403);
      const { preview, newGrades, lockIds, readyIds } = await evaluate(tx, input.classId, input.termId);
      if (preview.fingerprint !== input.fingerprint) throw accessError("Marks or pupils changed since the preview. Check the new preview, then publish.", 409);
      if (!readyIds.length) throw accessError("No pupil is ready to publish", 409);

      await tx.grade.createMany({ data: newGrades });
      const cards = await generateReportCardsInTransaction(tx, { classId: input.classId, termId: input.termId, studentIds: readyIds });
      const updated = await tx.reportCard.updateMany({
        where: { termId: input.termId, classId: input.classId, studentId: { in: readyIds }, status: "GENERATED" },
        data: { status: "PUBLISHED", publishedAt: new Date() },
      });
      if (cards.generated !== readyIds.length || updated.count !== readyIds.length) throw accessError("Not every ready report card could be made. Nothing was published.", 409);
      await tx.assignment.updateMany({ where: { id: { in: lockIds } }, data: { isLocked: true } });
      const leftOut = preview.pupils.filter((pupil) => pupil.status === "NOT_READY");
      await tx.auditLog.create({
        data: {
          actorUserId: String(actorId), actorRole: "ADMIN", action: "REPORT_CARDS_PUBLISHED", entityType: "ResultPublication", entityId: `${input.classId}:${input.termId}`,
          metadata: { classId: input.classId, termId: input.termId, publishedStudentIds: readyIds, leftOutStudentIds: leftOut.map((pupil) => pupil.studentId), gradesCreated: newGrades.length, assignmentsLocked: lockIds.length },
        },
      });
      return { published: readyIds.length, gradesCreated: newGrades.length, leftOut };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 60_000 });
  } catch (error: any) {
    // Someone saved a mark or published at the same moment. Nothing was written.
    if (["P2034", "P2002"].includes(error.code)) throw accessError("Something changed while publishing. Nothing was published. Check the preview and try again.", 409);
    throw error;
  }
}
