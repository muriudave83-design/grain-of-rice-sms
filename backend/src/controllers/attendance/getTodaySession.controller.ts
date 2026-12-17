import { Request, Response } from "express";
import prisma from "../../prisma";
import { canManageClass } from "./markAttendance.controller";

export const getTodaySession = async (req: Request, res: Response) => {
  try {
    const classId = Number(req.params.classId);

    if (!Number.isInteger(classId)) return res.status(400).json({ message: "Invalid classId" });
    if (!(await canManageClass(req.user, classId))) return res.status(403).json({ message: "You are not assigned to this class" });

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);

    const session = await prisma.attendanceSession.findFirst({
      where: {
        classId,
        date: {
          gte: today,
          lt: tomorrow,
        },
      },
      orderBy: { id: "desc" },
    });

    if (!session) {
      return res.status(404).json({ message: "No session today" });
    }

    return res.status(200).json(session);
  } catch (error) {
    (void ["Get today session error:",error], console.error("School operation event: getTodaySession.controller.ts"));
    return res.status(500).json({ message: "Server error" });
  }
};
