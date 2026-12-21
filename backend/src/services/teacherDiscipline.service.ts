import { PrismaClient } from "@prisma/client";
import { classInYear, notPrepared, openedByRollover, yearPupilSelect } from "./yearEnrollment.service";

type DisciplineClient = Pick<PrismaClient, "student" | "term" | "discipline">;

const assignedStudentWhere = (teacherId: number) => ({
  class: { isArchived: false, teacherSubjects: { some: { teacherId, isActive: true } } },
});

export async function listTeacherDisciplineStudents(client: DisciplineClient, teacherId: number) {
  return client.student.findMany({
    where: { isArchived: false, ...assignedStudentWhere(teacherId) },
    include: { class: { select: { id: true, name: true } } },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
  });
}

export async function findTeacherStudent(
  client: DisciplineClient,
  teacherId: number,
  studentId: number,
  activeOnly = false,
) {
  return client.student.findFirst({
    where: {
      id: studentId,
      ...(activeOnly ? { isArchived: false } : {}),
      ...assignedStudentWhere(teacherId),
    },
    select: { ...yearPupilSelect, isArchived: true },
  });
}

/** Only the years in which the pupil was recorded in this class. */
export async function termsOfPupil<T extends { academicYear: string }>(client: any, student: any, terms: T[]) {
  const own: T[] = [];
  for (const term of terms) if (classInYear(student, term.academicYear, await openedByRollover(client, term.academicYear)) === student.classId) own.push(term);
  return own;
}

export async function listTeacherTerms(
  client: DisciplineClient,
  teacherId: number,
  studentId?: number,
) {
  if (studentId !== undefined) {
    const student = await findTeacherStudent(client, teacherId, studentId, true);
    if (!student) return null;
    if (student.classId === null) return [];
    const terms = await client.term.findMany({
      where: { classId: student.classId, ...notPrepared },
      include: { class: { select: { id: true, name: true } } },
      orderBy: [{ startDate: "desc" }, { id: "desc" }],
    });
    return termsOfPupil(client, student, terms);
  }

  return client.term.findMany({
    where: { ...notPrepared, class: { isArchived: false, teacherSubjects: { some: { teacherId, isActive: true } } } },
    include: { class: { select: { id: true, name: true } } },
    orderBy: [{ startDate: "desc" }, { id: "desc" }],
  });
}

export async function listTeacherDisciplineRecords(client: DisciplineClient, teacherId: number) {
  return client.discipline.findMany({
    where: { student: assignedStudentWhere(teacherId) },
    include: {
      student: { include: { class: { select: { id: true, name: true } } } },
      term: true,
      recordedBy: { select: { id: true, name: true, role: true } },
    },
    orderBy: [{ date: "desc" }, { id: "desc" }],
  });
}

export async function createTeacherDisciplineRecord(
  client: DisciplineClient,
  teacherId: number,
  input: { studentId: number; termId: number; type: string; note?: string; incidentAt: Date },
) {
  const student = await findTeacherStudent(client, teacherId, input.studentId, true);
  if (!student) return { error: "STUDENT_FORBIDDEN" as const };
  if (student.classId === null) return { error: "STUDENT_FORBIDDEN" as const };

  const term = await client.term.findFirst({
    where: { id: input.termId, classId: student.classId },
    select: { id: true, isLocked: true, isActive: true, academicYear: true },
  });
  if (!term || !(await termsOfPupil(client, student, [term])).length) return { error: "TERM_FORBIDDEN" as const };
  if (term.isLocked || !term.isActive) return { error: "TERM_LOCKED" as const };

  const record = await client.discipline.create({
    data: {
      studentId: student.id,
      termId: term.id,
      type: input.type.trim(),
      notes: input.note?.trim() || "",
      recordedById: teacherId,
      date: input.incidentAt,
    },
    include: {
      student: { include: { class: { select: { id: true, name: true } } } },
      term: true,
      recordedBy: { select: { id: true, name: true, role: true } },
    },
  });
  return { record };
}
