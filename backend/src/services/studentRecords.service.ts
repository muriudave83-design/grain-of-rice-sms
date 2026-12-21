import { AttendancePeriod, AttendanceSessionStatus, AttendanceStatus } from "@prisma/client";
import { getLetterGrade } from "../utils/gradeDescriptions";
import { accessError } from "./accountAccess.service";
import { inclusiveSchoolDateRange } from "./attendance/reportAttendance.service";
import { summarizeAttendanceDays } from "./attendance/attendanceDomain";
import { loadAuthoritativeReportResults } from "./authoritativeReport.service";
import { notPrepared, classInYear } from "./yearEnrollment.service";

/**
 * One pupil's own records, read live. Every query is keyed by the pupil's number, which the caller takes
 * from the sign-in and never from the request. Terms come from the pupil's own records and enrollments,
 * not from the current class alone, so 2026 stays visible after the pupil moves up.
 */
const FIRST_PORTAL_YEAR = 2026;

export type PortalStudent = { id: number; class: { id: number; name: string } | null };

const termSelect = { id: true, classId: true, name: true, academicYear: true, startDate: true, endDate: true, isActive: true, class: { select: { id: true, name: true } } } as const;
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

function withinTerm(date: Date, term: { startDate: Date; endDate: Date }) {
  const { start, end } = inclusiveSchoolDateRange(term.startDate, term.endDate);
  return date >= start && date <= end;
}

type Entry = { period: AttendancePeriod; status: AttendanceStatus; session: { id: number; classId: number; termId: number | null; date: Date; status: AttendanceSessionStatus } };

const loadEntries = (client: any, studentId: number): Promise<Entry[]> => client.attendanceEntry.findMany({
  where: { studentId },
  select: { period: true, status: true, session: { select: { id: true, classId: true, termId: true, date: true, status: true } } },
});

export async function loadStudentTerms(client: any, student: PortalStudent) {
  const [scores, grades, cards, entries, enrollments] = await Promise.all([
    client.score.findMany({ where: { studentId: student.id }, select: { assignment: { select: { termId: true } } } }),
    client.grade.findMany({ where: { studentId: student.id }, select: { termId: true } }),
    client.reportCard.findMany({ where: { studentId: student.id, status: "PUBLISHED" }, select: { termId: true } }),
    loadEntries(client, student.id),
    client.studentClassEnrollment.findMany({ where: { studentId: student.id, classId: { not: null } }, select: { id: true, classId: true, academicYear: true, status: true, startedAt: true, endedAt: true } }),
  ]);
  const recorded = new Set<number>([
    ...scores.map((score: any) => score.assignment.termId),
    ...grades.map((grade: any) => grade.termId),
    ...cards.map((card: any) => card.termId),
    ...entries.flatMap((entry) => (entry.session.termId ? [entry.session.termId] : [])),
  ]);
  const classIds = new Set<number>([...enrollments.map((entry: any) => entry.classId), ...entries.map((entry) => entry.session.classId), ...(student.class ? [student.class.id] : [])]);
  const candidates = await client.term.findMany({
    where: { OR: [{ id: { in: [...recorded] } }, { classId: { in: [...classIds] }, ...notPrepared }] },
    select: termSelect,
    orderBy: [{ startDate: "desc" }, { id: "desc" }],
  });
  const terms = candidates.filter((term: any) => {
    if (recorded.has(term.id)) return true;
    if (entries.some((entry) => entry.session.termId === null && entry.session.classId === term.classId && withinTerm(entry.session.date, term))) return true;
    if (!(Number.parseInt(term.academicYear, 10) >= FIRST_PORTAL_YEAR)) return false;
    const own = enrollments.filter((entry: any) => entry.classId === term.classId);
    // A pupil placed in a class without an enrollment record still sees that class's open terms.
    if (!own.length) return term.classId === student.class?.id && term.isActive;
    // In a recorded year a class with none of the pupil's records shows only if it is the class they ended up in.
    return own.some((entry: any) => entry.academicYear
      ? entry.academicYear === term.academicYear && classInYear({ classId: student.class?.id ?? null, classEnrollments: enrollments }, term.academicYear, false) === term.classId
      : (!entry.startedAt || entry.startedAt <= inclusiveSchoolDateRange(term.startDate, term.endDate).end) && (!entry.endedAt || entry.endedAt >= term.startDate));
  });
  return { terms, entries };
}

async function ownTerm(client: any, student: PortalStudent, termId: number) {
  if (!Number.isSafeInteger(termId) || termId <= 0) throw accessError("Choose an academic term");
  const { terms, entries } = await loadStudentTerms(client, student);
  const term = terms.find((entry: any) => entry.id === termId);
  if (!term) throw accessError("You have no records in this term", 404);
  return { term, entries };
}

export type MarkStatus = "PROVISIONAL" | "PUBLISHED" | "MISSING";
export type GradeStatus = "PUBLISHED" | "BEING_REVIEWED" | "NOT_YET_PUBLISHED";

/**
 * Saved marks show at once. They are "Published" only while the pupil's subject grade is published and still
 * agrees with the marks; a later change makes them provisional again and the grade "being reviewed".
 */
export async function loadStudentMarks(client: any, student: PortalStudent, termId: number) {
  const { term } = await ownTerm(client, student, termId);
  const [{ classSubjects, resultsByStudent }, assignments, grades] = await Promise.all([
    loadAuthoritativeReportResults(client, { classId: term.classId, termId, studentIds: [student.id] }),
    client.assignment.findMany({
      where: { termId, teacherSubject: { classId: term.classId } },
      select: { id: true, title: true, maxPoints: true, dueDate: true, teacherSubject: { select: { subjectId: true, subject: { select: { name: true } } } }, scores: { where: { studentId: student.id }, select: { score: true } } },
      orderBy: [{ position: "asc" }, { id: "asc" }],
    }),
    client.grade.findMany({ where: { studentId: student.id, termId }, select: { subjectId: true, total: true, subject: { select: { name: true } } } }),
  ]);
  const results = resultsByStudent.get(student.id) ?? [];
  const names = new Map<number, string>(classSubjects.map((entry: any) => [entry.subjectId, entry.subject.name]));
  // Keep a subject that has since left the class list if this pupil has a mark or grade in it.
  for (const item of assignments) if (item.scores.length && !names.has(item.teacherSubject.subjectId)) names.set(item.teacherSubject.subjectId, item.teacherSubject.subject.name);
  for (const grade of grades) if (!names.has(grade.subjectId)) names.set(grade.subjectId, grade.subject.name);

  const subjects = [...names].map(([subjectId, subjectName]) => {
    const grade = grades.find((entry: any) => entry.subjectId === subjectId);
    const result = results.find((entry: any) => entry.subjectId === subjectId);
    const gradeStatus: GradeStatus = !grade ? "NOT_YET_PUBLISHED" : result?.needsRevalidation ? "BEING_REVIEWED" : "PUBLISHED";
    return {
      subjectId,
      subjectName,
      gradeStatus,
      gradePercentage: gradeStatus === "PUBLISHED" ? Number(grade.total) : null,
      grade: gradeStatus === "PUBLISHED" ? getLetterGrade(Number(grade.total)) : null,
      assignments: assignments.filter((item: any) => item.teacherSubject.subjectId === subjectId).map((item: any) => {
        const mark = item.scores[0]?.score;
        const saved = typeof mark === "number" && Number.isFinite(mark);
        const status: MarkStatus = !saved ? "MISSING" : gradeStatus === "PUBLISHED" ? "PUBLISHED" : "PROVISIONAL";
        return { id: item.id, title: item.title, maximum: item.maxPoints, marks: saved ? mark : null, percentage: saved && item.maxPoints > 0 ? (mark / item.maxPoints) * 100 : null, status };
      }),
    };
  }).sort((left, right) => left.subjectName.localeCompare(right.subjectName));
  return { termId, subjects };
}

export type AttendanceRow = { date: string; period: AttendancePeriod; status: AttendanceStatus | null; state: "CONFIRMED" | "NOT_YET_CONFIRMED" | "BEING_CHECKED" };
const periodOrder: Record<AttendancePeriod, number> = { LEGACY: 0, MORNING: 1, AFTERNOON: 2 };

/**
 * One line for each recorded session. A submitted register outranks drafts, as it does on report cards.
 * Registers of equal standing that disagree are "being checked" and give no answer either way.
 */
export function resolveAttendanceRows(entries: Entry[]) {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = `${dayOf(entry.session.date)}:${entry.period}`;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return [...groups.values()].map((group) => {
    const submitted = group.filter((entry) => entry.session.status === AttendanceSessionStatus.SUBMITTED);
    const used = submitted.length ? submitted : group;
    const agreed = new Set(used.map((entry) => entry.status)).size === 1;
    const row: AttendanceRow = {
      date: dayOf(used[0].session.date),
      period: used[0].period,
      status: agreed ? used[0].status : null,
      state: !agreed ? "BEING_CHECKED" : submitted.length ? "CONFIRMED" : "NOT_YET_CONFIRMED",
    };
    return { row, entries: used };
  }).sort((left, right) => right.row.date.localeCompare(left.row.date) || periodOrder[left.row.period] - periodOrder[right.row.period]);
}

export async function loadStudentAttendance(client: any, student: PortalStudent, termId: number) {
  const { term, entries } = await ownTerm(client, student, termId);
  const belongs = (entry: Entry) => entry.session.termId === term.id ||
    (entry.session.termId === null && entry.session.classId === term.classId && withinTerm(entry.session.date, term));
  const sessions = resolveAttendanceRows(entries).filter((group) => group.entries.some(belongs)).map((group) => group.row);
  const confirmed = summarizeAttendanceDays(sessions.filter((row) => row.state === "CONFIRMED").map((row) => ({ period: row.period, status: row.status!, date: new Date(`${row.date}T00:00:00.000Z`) })));
  return {
    termId,
    sessions,
    // Full days from submitted registers only. Nothing unconfirmed, conflicting or unrecorded is counted.
    confirmed: confirmed.completedDays > 0
      ? { days: confirmed.completedDays, present: confirmed.present, absent: confirmed.absent, late: confirmed.late, excused: confirmed.excused }
      : null,
    notYetConfirmed: sessions.filter((row) => row.state === "NOT_YET_CONFIRMED").length,
    beingChecked: sessions.filter((row) => row.state === "BEING_CHECKED").length,
  };
}
