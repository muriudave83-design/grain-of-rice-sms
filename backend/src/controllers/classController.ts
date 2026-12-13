import {historicalScope} from "../services/historicalEnrollment.service";
import { Request, Response } from "express";
import prisma from "../prisma";

export const getStudentsByClass = async (req: Request, res: Response) => {
  try {
    const classId = Number(req.params.id);

    const students = await prisma.student.findMany({
      where: Number(req.query.termId)?await historicalScope(prisma,classId,Number(req.query.termId)):{classId,isArchived:false,placementStatus:"ENROLLED"},
      select: {
        id: true,
        firstName: true,
        lastName: true,
        admissionNo: true,
      }
    });

    res.json(students);
  } catch (error) {
    (void [error], console.error("School operation event: classController.ts"));
    res.status(500).json({ message: "Failed to fetch students" });
  }
};
