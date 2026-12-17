// backend/src/routes/gradebookRoutes.ts
import { Router } from "express";
import { prisma } from "../prisma/client";
import {
  getTeacherGradebook,
  getParentGradebook,
  getAdminOverview,
} from "../controllers/gradebookController";
import { getGradebookGrid } from "../controllers/gradebookGrid.controller";
import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";
import { Role } from "@prisma/client";
import { pupilsInClassYear } from "../services/yearEnrollment.service";

const router = Router();

// ======================================================
// 🟢 Gradebook Grid (Teacher)
// GET /api/gradebook?classId=&subjectId=
// ======================================================
router.get(
  "/",
  authenticate,
  requireRole([Role.TEACHER]),
  getGradebookGrid
);

// ======================================================
// 🟢 Save or Update Score (Teacher)
// POST /api/gradebook/score
// ======================================================
router.post(
  "/score",
  authenticate,
  requireRole([Role.TEACHER]),
  async (req, res) => {
    try {
      const { assessmentId, studentId, score } = req.body;

      if (
        !assessmentId ||
        !studentId ||
        score === undefined ||
        score === null
      ) {
        return res.status(400).json({
          message: "assessmentId, studentId, and score required",
        });
      }

      const assessment = await prisma.assessment.findUnique({
        where: { id: Number(assessmentId) },
        select: { id: true, classId: true, subjectId: true, maxScore: true, status: true, term: { select: { isActive: true, isLocked: true, academicYear: true } } },
      });
      if (!assessment) return res.status(404).json({ message: "Assessment not found" });
      const [assigned, student] = await Promise.all([
        prisma.teacherSubject.findFirst({
          where: { teacherId: req.user!.id, classId: assessment.classId, subjectId: assessment.subjectId, isActive: true, class: { isArchived: false } },
          select: { id: true },
        }),
        pupilsInClassYear(prisma, assessment.classId, assessment.term.academicYear).then((pupils) => pupils.find((pupil: any) => pupil.id === Number(studentId))),
      ]);
      if (!assigned) return res.status(403).json({ message: "Active teacher assignment required" });
      if (!student) return res.status(400).json({ message: "Student is not active in this class" });
      if (assessment.status !== "DRAFT" || assessment.term.isLocked || !assessment.term.isActive) return res.status(409).json({ message: "Assessment or term is locked, inactive, or submitted" });
      if (!Number.isFinite(Number(score)) || Number(score) < 0 || Number(score) > assessment.maxScore) return res.status(400).json({ message: "Invalid score" });

      const saved = await prisma.assessmentScore.upsert({
        where: {
          assessmentId_studentId: {
            assessmentId: Number(assessmentId),
            studentId: Number(studentId),
          },
        },
        update: {
          score: Number(score),
        },
        create: {
          assessmentId: Number(assessmentId),
          studentId: Number(studentId),
          score: Number(score),
        },
      });

      return res.json(saved);
    } catch (err) {
      (void ["Failed to save score:",err], console.error("School operation event: gradebookRoutes.ts"));
      return res.status(500).json({
        message: "Failed to save score",
      });
    }
  }
);

// ======================================================
// 🟢 Teacher Summary View
// GET /api/gradebook/teacher/subject/:subjectId
// ======================================================
router.get(
  "/teacher/subject/:subjectId",
  authenticate,
  requireRole([Role.TEACHER]),
  getTeacherGradebook
);

// ======================================================
// 🟢 Parent View (Single Student)
// GET /api/gradebook/parent/student/:studentId
// ======================================================
router.get(
  "/parent/student/:studentId",
  authenticate,
  requireRole([Role.PARENT]),
  getParentGradebook
);

// ======================================================
// 🟢 Admin Overview
// GET /api/gradebook/admin/overview
// ======================================================
router.get(
  "/admin/overview",
  authenticate,
  requireRole([Role.ADMIN]),
  getAdminOverview
);

export default router;
