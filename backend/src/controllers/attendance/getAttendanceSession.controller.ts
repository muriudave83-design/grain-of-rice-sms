import {historicalScope, historicalTeacherAllowed} from "../../services/historicalEnrollment.service";
import { Request, Response } from "express";
import { canManageClass } from "./markAttendance.controller";
import { Role } from "@prisma/client";
import { prisma } from "../../prisma/client";

export async function getAttendanceSession(req: Request, res: Response) {
  try {
    const sessionId = Number(req.params.id);

    // ✅ Validate sessionId early
    if (isNaN(sessionId)) {
      console.warn("⚠️ Invalid session ID");

      return res.status(200).json({
        session: null,
        students: [],
        entries: [],
        message: "Invalid session ID",
      });
    }

    const session = await prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      include: {
        entries: true,
        class: true,
      },
    });

    // ✅ FAIL-SAFE: No session → return empty, not error
    if (!session) {
      (void [`⚠️ Session not found: ${sessionId}`], console.warn("School operation event: getAttendanceSession.controller.ts"));

      return res.status(200).json({
        session: null,
        students: [],
        entries: [],
        message: "No session found",
      });
    }

    const canEdit = await canManageClass(req.user, session.classId);
    if (req.user?.role === Role.TEACHER) {
      const allowed=canEdit || session.teacherId===req.user.id || (session.termId && await historicalTeacherAllowed(prisma,req.user.id,session.classId,session.termId));
      if(!allowed)return res.status(403).json({message:"Forbidden"});
    }

    const students = await prisma.student.findMany({
      where: session.termId ? await historicalScope(prisma,session.classId,session.termId) : { OR: [
        { id: { in: session.entries.map((entry) => entry.studentId) } },
        // A register outside every term still lists the class while it is being filled in.
        ...(session.status === "DRAFT" && canEdit ? [{ classId: session.classId, isArchived: false }] : []),
      ] },
      select: { id: true, firstName: true, lastName: true, admissionNo: true, classId: true },
      orderBy: [
        { firstName: "asc" },
        { lastName: "asc" }
      ]
    });

    return res.status(200).json({
      session,
      students,
      entries: session.entries,
      canEdit,
    });

  } catch (error) {
    (void ["❌ Attendance session error:",error], console.error("School operation event: getAttendanceSession.controller.ts"));

    // ✅ FAIL-SAFE: Never crash UI
    return res.status(200).json({
      session: null,
      students: [],
      entries: [],
      message: "Failed to load attendance session",
    });
  }
}
