import {historicalScope} from "../../services/historicalEnrollment.service";
import {safeUserSelect} from "../../services/accountAccess.service";
import { Request, Response } from "express";
import { prisma } from "../../prisma/client";

export async function getClassAttendance(req: Request, res: Response) {
  try {
    const classId = Number(req.params.classId);

    // ✅ Get students WITH user
    const students = await prisma.student.findMany({
      where: Number(req.query.termId)?await historicalScope(prisma,classId,Number(req.query.termId)):{classId,isArchived:false,placementStatus:"ENROLLED"},
      include: {
        user: {select:safeUserSelect},
      },
    });

    // ✅ Format response
    const result = students.map((s) => ({
      studentId: s.id,
      name: s.user?.name || "Unknown",
      status: null,
    }));

    res.json(result);
  } catch (err) {
    (void ["Error fetching class attendance:",err], console.error("School operation event: getClassAttendance.controller.ts"));
    res.status(500).json({ message: "Internal server error" });
  }
}
