import {historicalTeacherAllowed} from "../services/historicalEnrollment.service";
import { Request, Response } from "express";
import { prisma } from "../prisma/client";
import { summarizeAttendanceDays } from "../services/attendance/attendanceDomain";

// ✅ EXISTING FUNCTION (UNCHANGED)
export const getStudentTranscript = async (
  req: Request,
  res: Response
) => {
  if(req.user?.role === "STUDENT" || req.user?.role === "PARENT")return res.status(403).json({message:"Use Academic history to view your published results."});
  const studentId = Number(req.params.id);

  try {
    const transcripts = await prisma.transcript.findMany({
      where: { studentId },
      include: {
        entries: true,term:true,
      },
      orderBy: { createdAt: "desc" },
    });

    const allowed=req.user!.role==="ADMIN"?transcripts:(await Promise.all(transcripts.map(async t=>await historicalTeacherAllowed(prisma,req.user!.id,t.classId,t.termId)?t:null))).filter(Boolean);
    res.json(allowed);
  } catch (err) {


    res.status(500).json({
      message: "Failed to fetch transcript",
    });
  }
};

// ✅ NEW FUNCTION — ADD THIS
export const addContactLog = async (
  req: Request,
  res: Response
) => {
  const studentId = Number(req.params.id);
  const { message } = req.body;

  // 🔒 VALIDATION
  if (!message) {
    return res.status(400).json({
      message: "Message is required",
    });
  }

  try {
    const log = await prisma.parentContactLog.create({
      data: {
        studentId,
        message,
        createdAt: new Date(), // ✅ TIMESTAMP
      },
    });

    res.status(201).json(log);
  } catch (err) {


    res.status(500).json({
      message: "Failed to add contact log",
    });
  }
};

// ✅ (OPTIONAL BUT IMPORTANT) — FETCH DETAILS WITH LOGS
export const getStudentDetails = async (
  req: Request,
  res: Response
) => {
  const studentId = Number(req.params.id);
  const termId = Number(req.query.termId);

  try {
    // attendance count
    const attendanceEntries = await prisma.attendanceEntry.findMany({
      where: {
        studentId,
        session: {
          termId,
        },
      },
      include: { session: true },
    });
    const attendanceSummary = summarizeAttendanceDays(attendanceEntries.map((entry) => ({
      period: entry.period,
      status: entry.status,
      date: entry.session.date,
    })));
    const attendance = attendanceSummary.absent;
    const present = attendanceSummary.present;

    // logs
    const logs = await prisma.parentContactLog.findMany({
      where: { studentId },

      orderBy: {
        createdAt: "desc",
      }, // 🔥 IMPORTANT
    });

    res.json({
      present,
      absent: attendance,
      logs,
    });
  } catch (err) {


    res.status(500).json({
      message: "Failed to fetch student details",
    });
  }
};

export const updateHealth = async (
  req: Request,
  res: Response
) => {
  const studentId = Number(req.params.id);
  const { healthNotes } = req.body;

  try {
    await prisma.student.update({
      where: { id: studentId },

      data: {
        healthNotes,
      },
    });

    res.json({
      message: "Health notes updated",
    });
  } catch (err) {


    res.status(500).json({
      message: "Failed to update health notes",
    });
  }
};
