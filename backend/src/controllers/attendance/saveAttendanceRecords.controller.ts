import { Request, Response } from "express";
import { AttendancePeriod, AttendanceStatus } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { pupilsInClassYear, registerYear } from "../../services/yearEnrollment.service";
import { canManageClass, lockDraftRegister } from "./markAttendance.controller";

const positive = (value: unknown) => Number.isInteger(value) && Number(value) > 0;

export async function saveAttendanceRecords(req: Request, res: Response) {
  try {
    const sessionId = Number(req.params.id);
    if (!positive(sessionId)) return res.status(400).json({ message: "Invalid session ID" });

    const session = await prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      select: { classId: true, date: true, termId: true },
    });
    if (!session) return res.status(404).json({ message: "Session not found" });
    // Before anything else, so that a refused teacher learns nothing about the register.
    if (!(await canManageClass(req.user, session.classId))) {
      return res.status(403).json({ message: "You are not assigned to this class" });
    }

    const records = req.body?.records;
    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ message: "Attendance records are required" });
    }
    const statuses = Object.values(AttendanceStatus);
    const byStudent = new Map<number, AttendanceStatus>();
    for (const record of records) {
      const studentId = Number(record?.studentId);
      if (!positive(studentId) || !statuses.includes(record?.status) || byStudent.has(studentId)) {
        return res.status(400).json({ message: "Invalid attendance records" });
      }
      byStudent.set(studentId, record.status);
    }

    await prisma.$transaction(async (tx) => {
      await lockDraftRegister(tx, sessionId);
      const studentIds = [...byStudent.keys()];
      // A pupil who has since moved class can still be corrected on a register they are already on.
      const academicYear = await registerYear(tx, session.classId, session.date, session.termId);
      const allowed = new Set((await pupilsInClassYear(tx, session.classId, academicYear)).map((pupil: any) => pupil.id));
      for (const entry of await tx.attendanceEntry.findMany({ where: { attendanceSessionId: sessionId }, select: { studentId: true } })) allowed.add(entry.studentId);
      if (studentIds.some((id) => !allowed.has(id))) throw { status: 400, message: "Every student must belong to this class" };
      const period = AttendancePeriod.MORNING;
      for (const [studentId, status] of byStudent) {
        await tx.attendanceEntry.upsert({
          where: { attendanceSessionId_studentId_period: { attendanceSessionId: sessionId, studentId, period } },
          update: { status },
          create: { attendanceSessionId: sessionId, studentId, period, status },
        });
      }
    });

    return res.json({ message: "Attendance saved" });
  } catch (error: any) {
    if (error?.status) return res.status(error.status).json({ message: error.message });
    return res.status(500).json({ message: "Failed to save attendance" });
  }
}
