import { Prisma } from "@prisma/client";
import { inclusiveSchoolDateRange } from "./attendance/reportAttendance.service";

/**
 * The recorded-year rule, written once.
 *
 * Work for a year accepts only the pupils recorded in that class for that year. A pupil's present class says
 * nothing about an earlier or later year. Pupils whose present enrollment has no recorded year (everyone, until
 * the first rollover records it) still count by present class, but never in a year that was opened by a rollover.
 */
export const yearError = (message: string, status = 409) => Object.assign(new Error(message), { status });

/** Off unless deliberately switched on. While off, nobody can run a rollover and a new year starts the way it always has. */
export const rolloverEnabled = () => process.env.ACADEMIC_ROLLOVER_ENABLED === "true";

/** Marks an enrollment that the administrator replaced because the pupil was repeating, so it no longer counts as membership of that class. */
export const REPLACED_BY_REPEAT = "ROLLOVER_REPLACED";

type EnrollmentFact = { id: number; classId: number | null; academicYear: string | null; status: string };
export type YearPupil = { classId: number | null; placementStatus?: string; classEnrollments?: EnrollmentFact[] };

export const yearPupilSelect = {
  id: true, classId: true, placementStatus: true,
  classEnrollments: { select: { id: true, classId: true, academicYear: true, status: true } },
} as const;

export async function openedByRollover(client: any, academicYear: string | undefined) {
  if (!academicYear) return false;
  return Boolean(await client.academicRollover?.findFirst({ where: { status: "COMPLETED", destinationYear: academicYear }, select: { id: true } }));
}

/** The class a pupil belongs to for a year. After a transfer inside the year, the later class. */
export function classInYear(pupil: YearPupil, academicYear: string, yearOpenedByRollover: boolean): number | null {
  const enrollments = pupil.classEnrollments ?? [];
  const recorded = enrollments
    .filter((entry) => entry.academicYear === academicYear)
    .sort((a, b) => Number(b.status === "CURRENT") - Number(a.status === "CURRENT") || b.id - a.id);
  if (recorded.length) return recorded[0].classId;
  if (yearOpenedByRollover || (pupil.placementStatus ?? "ENROLLED") !== "ENROLLED") return null;
  return enrollments.some((entry) => entry.status === "CURRENT" && entry.academicYear) ? null : pupil.classId;
}

/** The same rule for queries that must lock the pupil's row. `s` is the Student table. */
export const classInYearSql = (academicYear: string) => Prisma.sql`
  CASE
    WHEN EXISTS (SELECT 1 FROM "StudentClassEnrollment" e WHERE e."studentId" = s.id AND e."academicYear" = ${academicYear})
      THEN (SELECT e."classId" FROM "StudentClassEnrollment" e WHERE e."studentId" = s.id AND e."academicYear" = ${academicYear}
            ORDER BY (e.status = 'CURRENT') DESC, e.id DESC LIMIT 1)
    WHEN s."placementStatus" <> 'ENROLLED'
      OR EXISTS (SELECT 1 FROM "StudentClassEnrollment" e WHERE e."studentId" = s.id AND e.status = 'CURRENT' AND e."academicYear" IS NOT NULL)
      OR EXISTS (SELECT 1 FROM "AcademicRollover" r WHERE r.status = 'COMPLETED' AND r."destinationYear" = ${academicYear})
      THEN NULL
    ELSE s."classId"
  END`;

/** Pupils whose work can be entered for this class and year. Archived pupils are left out, as before. */
export async function pupilsInClassYear(client: any, classId: number, academicYear: string, select: any = {}) {
  const opened = await openedByRollover(client, academicYear);
  const pupils = await client.student.findMany({
    where: { isArchived: false, OR: [{ classId }, { classEnrollments: { some: { classId, academicYear } } }] },
    select: { ...select, ...yearPupilSelect },
    orderBy: { id: "asc" },
  });
  return pupils.filter((pupil: any) => classInYear(pupil, academicYear, opened) === classId);
}

/** The year the school is working in: the last rollover's new year or, before any rollover, the latest year with a started term. */
export async function currentAcademicYear(client: any): Promise<string | null> {
  const last = await client.academicRollover.findFirst({ where: { status: "COMPLETED" }, orderBy: { destinationYear: "desc" }, select: { destinationYear: true } });
  if (last) return last.destinationYear;
  const term = await client.term.findFirst({ where: { NOT: { isActive: false, isLocked: false } }, orderBy: { academicYear: "desc" }, select: { academicYear: true } });
  return term?.academicYear ?? null;
}

/** A prepared term is neither open nor closed, so nothing can be written in it yet. Needs no new database field. */
export const termState = (term: { isActive: boolean; isLocked: boolean }) =>
  term.isActive && !term.isLocked ? "OPEN" : !term.isActive && !term.isLocked ? "PREPARED" : "CLOSED";
export const notPrepared = { NOT: { isActive: false, isLocked: false } } as const;

/** Starting a later year before pupils move would put last year's pupils in its lists. */
export async function assertYearMayOpen(client: any, academicYear: string) {
  if (!rolloverEnabled()) return;
  const current = await currentAcademicYear(client);
  if (!current || academicYear <= current) return;
  if (await client.student.count({ where: { isArchived: false, placementStatus: "ENROLLED" } }) === 0) return;
  throw yearError(`Pupils are still in ${current}. Prepare ${academicYear} and move pupils with Academic Year Rollover first.`);
}

/** The academic year a register belongs to. A day outside every term counts in the year the school is working in. Refuses writing in a closed term. */
export async function registerYear(client: any, classId: number, date: Date, termId?: number | null, viewing = false): Promise<string> {
  const { start, end } = inclusiveSchoolDateRange(date, date);
  const term = await client.term.findFirst({
    where: termId ? { id: termId } : { classId, startDate: { lte: end }, endDate: { gte: start } },
    select: { academicYear: true, isActive: true, isLocked: true, name: true },
  });
  if (term) {
    if (termState(term) === "PREPARED") throw yearError(`${term.name} ${term.academicYear} has not been opened yet.`);
    if (!viewing && termState(term) === "CLOSED") throw yearError(`${term.name} ${term.academicYear} is closed, so its registers cannot be changed.`);
    return term.academicYear;
  }
  const day = String(date.getFullYear());
  const current = await currentAcademicYear(client);
  if (!current || current.split("/").includes(day)) return current ?? day;
  if (day > current && rolloverEnabled()) throw yearError(`Pupils are still in ${current}. Attendance for ${day} can be taken after pupils move into ${day}.`);
  return day;
}

/** Closing last year's terms must not stop fees, sponsorship or discipline while another term is open. */
export async function schoolIsLocked(client: any) {
  if (!(await client.term.findFirst({ where: { isLocked: true }, select: { id: true } }))) return false;
  return !(await client.term.findFirst({ where: { isActive: true, isLocked: false }, select: { id: true } }));
}

/** The year to record on a new enrollment. Unknown stays empty until the rollover records it with the administrator's confirmation. */
export async function yearForNewEnrollment(client: any) {
  const last = await client.academicRollover?.findFirst({ where: { status: "COMPLETED" }, orderBy: { destinationYear: "desc" }, select: { destinationYear: true } });
  return (last?.destinationYear as string | undefined) ?? null;
}
