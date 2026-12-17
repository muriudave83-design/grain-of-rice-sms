import { Request, Response } from "express";
import { AttendancePeriod, AttendanceStatus } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { pupilsInClassYear, registerYear } from "../../services/yearEnrollment.service";

export async function saveAttendanceRecords(req: Request, res: Response) {
  try {
    const sessionId = Number(req.params.id);
    const { records } = req.body;
    const period = AttendancePeriod.MORNING;

    const session = await prisma.attendanceSession.findUnique({
      where: { id: sessionId },
    });

    if (!session) {
      return res.status(404).json({ message: "Session not found" });
    }

    if (session.status !== "DRAFT") {
      return res.status(409).json({
        message: "Attendance session already submitted",
      });
    }

    if (!Array.isArray(records)) return res.status(400).json({ message: "Records are required" });
    if (req.user!.role === "TEACHER" && session.teacherId !== req.user!.id &&
      !(await prisma.teacherSubject.findFirst({ where: { teacherId: req.user!.id, classId: session.classId, isActive: true }, select: { id: true } }))) {
      return res.status(403).json({ message: "You are not assigned to this class" });
    }
    const academicYear = await registerYear(prisma, session.classId, session.date, session.termId);
    const allowed = new Set((await pupilsInClassYear(prisma, session.classId, academicYear)).map((pupil: any) => pupil.id));
    if (records.some((record: any) => !allowed.has(record.studentId))) {
      return res.status(409).json({ message: `Every pupil must be recorded in this class for ${academicYear}. Nothing was saved.` });
    }

    for (const record of records) {
      await prisma.attendanceEntry.upsert({
        where: {
          attendanceSessionId_studentId_period: {
            attendanceSessionId: sessionId,
            studentId: record.studentId,
            period,
          },
        },
        update: {
          status: record.status,
        },
        create: {
          attendanceSessionId: sessionId,
          studentId: record.studentId,
          period,
          status: record.status,
        },
      });
    }

    return res.json({ message: "Attendance saved" });
  } catch (error: any) {
    if (error?.status) return res.status(error.status).json({ message: error.message });
    return res.status(500).json({
      message: "Failed to save attendance",
    });
  }
}
