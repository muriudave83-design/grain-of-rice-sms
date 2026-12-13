import { Router } from "express";
import { prisma as basePrisma } from "../prisma/client";
const prisma: any = basePrisma;

import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";
import { Role } from "@prisma/client";

import { generateReportCardsForClass } from "../services/reportCard.service";
import { computeGradesForSubject } from "../services/grade.service";

const router = Router();

const hasActiveAssessmentAssignment = (teacherId: number, assessment: { classId: number; subjectId: number }) =>
  prisma.teacherSubject.findFirst({
    where: { teacherId, classId: assessment.classId, subjectId: assessment.subjectId, isActive: true },
    select: { id: true },
  });

/**
 * ============================================================
 * GET students + existing scores for an assessment
 * ============================================================
 */
router.get(
  "/:id/scores",
  authenticate,
  requireRole([Role.TEACHER]),
  async (req, res) => {
    try {
      console.log("🔥 SCORES ROUTE HIT");
      (void ["PARAM ID =",req.params.id], console.info("School operation event: assessmentScores.routes.ts"));
      (void ["USER =",req.user], console.info("School operation event: assessmentScores.routes.ts"));

      const id = Number(req.params.id);
      const user = req.user!;

      const assessment = await prisma.assessment.findUnique({
        where: { id },
        include: {
          subject: true,
          scores: true,
        },
      });

      if (!assessment) {
        return res.status(404).json({ message: "Assessment not found" });
      }

      if (!assessment.classId) {
        return res.status(400).json({
          message: "Assessment is not linked to a class",
        });
      }

      /**
       * OWNERSHIP CHECK
       */
      if (!(await hasActiveAssessmentAssignment(user.id, assessment))) {
        return res.status(403).json({
          message: "You are not allowed to access this assessment.",
        });
      }

      /**
       * CLASS ↔ SUBJECT LINK CHECK
       */
      const link = await prisma.classSubject.findFirst({
        where: {
          classId: assessment.classId,
          subjectId: assessment.subjectId,
        },
      });

      if (!link) {
        return res.status(403).json({
          message: "You are not allowed to access this assessment.",
        });
      }

      /**
       * LOAD STUDENTS VIA ENROLLMENT
       */
      const enrollments = await prisma.enrollment.findMany({
        where: {
          subjectId: assessment.subjectId,
          student: { classId: assessment.classId, isArchived: false },
        },
        include: {
          student: {
            select: {
              id: true,
              admissionNo: true,
              firstName: true,
              lastName: true,
            },
          },
        },
        orderBy: {
          student: { firstName: "asc" },
        },
      });

      const students = enrollments.map((e: any) => e.student);

      (void ["STUDENTS FOUND =",students.length], console.info("School operation event: assessmentScores.routes.ts"));

      res.json({
        assessment: {
          id: assessment.id,
          title: assessment.title,
          maxScore: assessment.maxScore,
          status: assessment.status,
        },
        students,
        scores: assessment.scores,
      });
    } catch (error) {
      (void ["GET SCORES ERROR",error], console.error("School operation event: assessmentScores.routes.ts"));
      res.status(500).json({ message: "Failed to load scores" });
    }
  }
);

/**
 * ============================================================
 * SAVE / UPDATE SCORES (DRAFT)
 * ============================================================
 */
router.post(
  "/:id/scores",
  authenticate,
  requireRole([Role.TEACHER]),
  async (req, res) => {
    try {
      const id = Number(req.params.id);
      const user = req.user!;
      const { scores } = req.body;

      if (!Array.isArray(scores)) {
        return res.status(400).json({
          message: "Invalid scores payload",
        });
      }

      const assessment = await prisma.assessment.findUnique({
        where: { id },
        include: { subject: true },
      });

      if (!assessment) {
        return res.status(404).json({ message: "Not found" });
      }

      if (!(await hasActiveAssessmentAssignment(user.id, assessment))) {
        return res.status(403).json({
          message: "You are not allowed to access this assessment.",
        });
      }

      const link = await prisma.classSubject.findFirst({
        where: {
          classId: assessment.classId,
          subjectId: assessment.subjectId,
        },
      });

      if (!link) {
        return res.status(403).json({
          message: "You are not allowed to access this assessment.",
        });
      }

      if (assessment.status === "SUBMITTED") {
        return res.status(400).json({
          message: "Assessment already submitted — locked",
        });
      }

      /**
       * SAVE SCORES
       */
      await Promise.all(
        scores.map((s: any) =>
          prisma.assessmentScore.upsert({
            where: {
              assessmentId_studentId: {
                assessmentId: id,
                studentId: Number(s.studentId),
              },
            },
            update: {
              score: Number(s.score),
            },
            create: {
              assessmentId: id,
              studentId: Number(s.studentId),
              score: Number(s.score),
            },
          })
        )
      );

      res.json({ message: "Scores saved" });
    } catch (error) {
      (void ["SAVE SCORES ERROR",error], console.error("School operation event: assessmentScores.routes.ts"));
      res.status(500).json({ message: "Failed to save scores" });
    }
  }
);

/**
 * ============================================================
 * SUBMIT (LOCK + COMPUTE GRADES + GENERATE REPORT CARDS)
 * ============================================================
 */
router.post(
  "/:id/submit",
  authenticate,
  requireRole([Role.TEACHER]),
  async (req, res) => {
    try {
      const id = Number(req.params.id);
      const user = req.user!;

      const assessment = await prisma.assessment.findUnique({
        where: { id },
        include: { subject: true },
      });

      if (!assessment) {
        return res.status(404).json({ message: "Not found" });
      }

      if (!(await hasActiveAssessmentAssignment(user.id, assessment))) {
        return res.status(403).json({
          message: "You are not allowed to access this assessment.",
        });
      }

      const link = await prisma.classSubject.findFirst({
        where: {
          classId: assessment.classId,
          subjectId: assessment.subjectId,
        },
      });

      if (!link) {
        return res.status(403).json({
          message: "You are not allowed to access this assessment.",
        });
      }

      if (assessment.status === "SUBMITTED") {
        return res.status(400).json({
          message: "Assessment already submitted",
        });
      }

      /**
       * LOCK ASSESSMENT
       */
      const updatedAssessment = await prisma.assessment.update({
        where: { id },
        data: { status: "SUBMITTED" },
      });

      /**
       * COMPUTE GRADES FOR SUBJECT
       */
      await computeGradesForSubject({
        classId: updatedAssessment.classId,
        subjectId: updatedAssessment.subjectId,
        termId: updatedAssessment.termId,
      });

      /**
       * GENERATE REPORT CARDS
       */
      await generateReportCardsForClass({
        classId: updatedAssessment.classId,
        termId: updatedAssessment.termId,
      });

      res.json({
        message: "Assessment submitted, grades computed, and report cards regenerated",
      });
    } catch (error) {
      (void ["SUBMIT ERROR",error], console.error("School operation event: assessmentScores.routes.ts"));
      res.status(500).json({
        message: "Failed to submit assessment",
      });
    }
  }
);

export default router;
