import { Request, Response } from "express";
import { AttendancePeriod, AttendanceSessionStatus, AttendanceStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { buildAfternoonCopies, parseClientAttendancePeriod } from "../../services/attendance/attendanceDomain";
import { resolveAttendanceTermId } from "../../services/attendance/reportAttendance.service";
import { pupilsInClassYear, registerYear } from "../../services/yearEnrollment.service";

function parseDay(value: unknown) {
  const date = value ? new Date(String(value)) : new Date();
  if (Number.isNaN(date.getTime())) return null;
  date.setHours(0, 0, 0, 0);
  const nextDay = new Date(date);
  nextDay.setDate(nextDay.getDate() + 1);
  return { date, nextDay };
}

/** A teacher only while assigned to the class; administrators and attendance officers always. */
export async function canManageClass(user: Request["user"], classId: number) {
  if (!user) return false;
  if (user.role === Role.ADMIN || user.role === Role.ATTENDANCE_OFFICER) return true;
  if (user.role !== Role.TEACHER) return false;
  return Boolean(await prisma.teacherSubject.findFirst({
    where: { teacherId: user.id, classId, isActive: true, class: { isArchived: false } },
    select: { id: true },
  }));
}

/** Holds the register until the save ends, so that it cannot be submitted halfway through. */
export async function lockDraftRegister(tx: Prisma.TransactionClient, sessionId: number) {
  const [row] = await tx.$queryRaw<Array<{ status: string }>>`SELECT "status"::text AS "status" FROM "AttendanceSession" WHERE "id" = ${sessionId} FOR UPDATE`;
  if (row?.status !== AttendanceSessionStatus.DRAFT) throw { status: 409, message: "Attendance session is locked" };
}

export async function markAttendance(req: Request, res: Response) {
  try {
    const studentId = Number(req.body.studentId);
    const classId = Number(req.body.classId);
    const status = req.body.status as AttendanceStatus;
    const period = parseClientAttendancePeriod(req.body.period);
    const day = parseDay(req.body.date);
    if (!Number.isInteger(studentId) || !Number.isInteger(classId) || !period || !day ||
      !Object.values(AttendanceStatus).includes(status)) {
      return res.status(400).json({ message: "Missing or invalid fields" });
    }
    if (!(await canManageClass(req.user, classId))) {
      return res.status(403).json({ message: "You are not assigned to this class" });
    }
    let session = await prisma.attendanceSession.findFirst({
      where: { classId, date: { gte: day.date, lt: day.nextDay } },
      orderBy: { id: "desc" },
    });
    const academicYear = await registerYear(prisma, classId, day.date, session?.termId);
    if (!(await pupilsInClassYear(prisma, classId, academicYear)).some((pupil: any) => pupil.id === studentId)) {
      return res.status(404).json({ message: `Active student not found in class for ${academicYear}` });
    }
    if (!session) {
      const termId = await resolveAttendanceTermId(prisma, classId, day.date);
      session = await prisma.attendanceSession.create({
        data: { classId, teacherId: req.user!.id, date: day.date, termId, status: AttendanceSessionStatus.DRAFT },
      });
    }
    const register = session;
    const record = await prisma.$transaction(async (tx) => {
      await lockDraftRegister(tx, register.id);
      if (period === AttendancePeriod.AFTERNOON) {
        const started = await tx.attendanceEntry.count({ where: { attendanceSessionId: register.id, period } });
        if (started === 0) throw { status: 409, message: "Start Afternoon before marking afternoon attendance" };
      }
      return tx.attendanceEntry.upsert({
        where: { attendanceSessionId_studentId_period: { attendanceSessionId: register.id, studentId, period } },
        update: { status },
        create: { studentId, attendanceSessionId: register.id, period, status },
      });
    });
    return res.json(record);
  } catch (error: any) {
    if (error?.status) return res.status(error.status).json({ message: error.message });
    (void ["Mark attendance error:",error], console.error("School operation event: markAttendance.controller.ts"));
    return res.status(500).json({ message: "Internal server error" });
  }
}

export async function markAllPresent(req: Request, res: Response) {
  const classId = Number(req.body.classId);
  const period = parseClientAttendancePeriod(req.body.period);
  const day = parseDay(req.body.date);
  if (!Number.isInteger(classId) || !period || !day) {
    return res.status(400).json({ message: "Missing or invalid fields" });
  }
  if (!(await canManageClass(req.user, classId))) {
    return res.status(403).json({ message: "You are not assigned to this class" });
  }
  try {
    const result = await prisma.$transaction(async (tx) => {
      let session = await tx.attendanceSession.findFirst({
        where: { classId, date: { gte: day.date, lt: day.nextDay } }, orderBy: { id: "desc" },
      });
      const academicYear = await registerYear(tx, classId, day.date, session?.termId);
      const students = await pupilsInClassYear(tx, classId, academicYear);
      if (!students.length) throw { status: 409, message: `No pupils are recorded in this class for ${academicYear}` };
      if (!session) {
        const termId = await resolveAttendanceTermId(tx, classId, day.date);
        session = await tx.attendanceSession.create({
          data: { classId, teacherId: req.user!.id, date: day.date, termId, status: AttendanceSessionStatus.DRAFT },
        });
      }
      await lockDraftRegister(tx, session.id);
      if (period === AttendancePeriod.AFTERNOON) {
        const started = await tx.attendanceEntry.count({ where: { attendanceSessionId: session.id, period } });
        if (started === 0) throw { status: 409, message: "Start Afternoon before marking afternoon attendance" };
      }
      for (const student of students) {
        await tx.attendanceEntry.upsert({
          where: { attendanceSessionId_studentId_period: { attendanceSessionId: session.id, studentId: student.id, period } },
          update: { status: AttendanceStatus.PRESENT },
          create: { attendanceSessionId: session.id, studentId: student.id, period, status: AttendanceStatus.PRESENT },
        });
      }
      return { sessionId: session.id, period, updated: students.length };
    });
    return res.json(result);
  } catch (error: any) {
    return res.status(error?.status ?? 500).json({ message: error?.message ?? "Failed to mark attendance" });
  }
}

export async function startAfternoonAttendance(req: Request, res: Response) {
  const classId = Number(req.params.classId);
  const day = parseDay(req.body.date);
  if (!Number.isInteger(classId)) return res.status(400).json({ message: "Invalid classId" });
  if (!day) return res.status(400).json({ message: "Invalid date" });
  if (!(await canManageClass(req.user, classId))) {
    return res.status(403).json({ message: "You are not assigned to this class" });
  }
  try {
    const result = await prisma.$transaction(async (tx) => {
      const session = await tx.attendanceSession.findFirst({
        where: { classId, date: { gte: day.date, lt: day.nextDay } }, orderBy: { id: "desc" },
      });
      if (!session) throw { status: 400, message: "Morning attendance has not been marked" };
      await lockDraftRegister(tx, session.id);
      const pupils = await pupilsInClassYear(tx, classId, await registerYear(tx, classId, day.date, session.termId));
      const morning = await tx.attendanceEntry.findMany({
        where: { attendanceSessionId: session.id, period: AttendancePeriod.MORNING,
          studentId: { in: pupils.map((pupil: any) => pupil.id) } },
      });
      if (morning.length === 0) throw { status: 400, message: "Morning attendance has not been marked" };
      await tx.attendanceEntry.createMany({
        data: buildAfternoonCopies(morning).map((entry) => ({
          attendanceSessionId: session.id, studentId: entry.studentId, period: entry.period,
          status: entry.status, note: entry.note,
        })),
        skipDuplicates: true,
      });
      const entries = await tx.attendanceEntry.findMany({
        where: { attendanceSessionId: session.id, period: AttendancePeriod.AFTERNOON },
        orderBy: { studentId: "asc" },
      });
      return { sessionId: session.id, initialized: true, entries };
    });
    return res.json(result);
  } catch (error: any) {
    return res.status(error?.status ?? 500).json({ message: error?.message ?? "Failed to start afternoon attendance" });
  }
}
