import { Router } from "express";
import { prisma as basePrisma } from "../prisma/client";

const prisma: any = basePrisma;

import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";
import { requireTeacherAssignment } from "../middlewares/teacherAssignmentGuard";
import { Role } from "@prisma/client";
import { computeGradesForSubject } from "../services/grade.service";
import { generateReportCardsForClass } from "../services/reportCard.service";
import { createAssessment } from "../controllers/assessmentController";
import { historicalScope } from "../services/historicalEnrollment.service";
import { pupilsInClassYear } from "../services/yearEnrollment.service";

const router = Router();

console.log("✅ assessmentRoutes LOADED");

/**
 * ============================================================
 * CREATE ASSESSMENT
 * ============================================================
 */
router.post(
  "/",
  authenticate,
  requireRole([Role.TEACHER]),
  requireTeacherAssignment,
  createAssessment
);

/**
 * ============================================================
 * TEACHER OWN ASSESSMENTS
 * ============================================================
 */
router.get(
  "/mine",
  authenticate,
  requireRole([Role.TEACHER]),
  async (req, res) => {
    const teacherId = req.user!.id;

    const assignments = await prisma.teacherSubject.findMany({
      where: { teacherId, isActive: true },
      select: { subjectId: true, classId: true }
    });

    const data = await prisma.assessment.findMany({
      where: {
        OR: assignments.map((a: any) => ({
          subjectId: a.subjectId,
          classId: a.classId
        }))
      },
      include: {
        subject: true,
        class: true,
        term: true
      },
      orderBy: { date: "desc" }
    });

    res.json(data);
  }
);

/**
 * ============================================================
 * TEACHER SUBJECTS FILTERED BY CLASS
 * ============================================================
 */
router.get(
  "/teacher/subjects",
  authenticate,
  requireRole([Role.TEACHER]),
  async (req, res) => {
    const teacherId = req.user!.id;
    const classId = Number(req.query.classId);

    if (!classId) {
      return res.status(400).json({ message: "classId is required" });
    }

    const assignments = await prisma.teacherSubject.findMany({
      where: { teacherId, classId, isActive: true },
      include: { subject: true },
      orderBy: { subject: { name: "asc" } }
    });

    res.json(assignments.map((a: any) => a.subject));
  }
);

/**
 * ============================================================
 * GET ASSESSMENTS
 * ============================================================
 */
router.get(
  "/",
  authenticate,
  requireRole([Role.TEACHER, Role.ADMIN]),
  async (req, res) => {
    const user = req.user!;
    const { type, classId, subjectId, termId, status } = req.query;

    let where: any = {};

    /**
     * Restrict teachers to their assigned subject/class combinations
     */
    if (user.role === Role.TEACHER) {
      const assignments = await prisma.teacherSubject.findMany({
        where: { teacherId: user.id, isActive: true },
        select: { subjectId: true, classId: true }
      });

      if (assignments.length === 0) {
        return res.json([]);
      }

      where.OR = assignments.map((a: any) => ({
        subjectId: a.subjectId,
        classId: a.classId
      }));
    }

    /**
     * Dynamic filters
     */
    if (type) where.type = type;
    if (classId) where.classId = Number(classId);
    if (subjectId) where.subjectId = Number(subjectId);
    if (termId) where.termId = Number(termId);
    if (status) where.status = status;

    const data = await prisma.assessment.findMany({
      where,
      include: { subject: true, class: true, term: true },
      orderBy: { date: "desc" }
    });

    res.json(data);
  }
);

/**
 * ============================================================
 * GET SINGLE ASSESSMENT
 * ============================================================
 */
router.get(
  "/:id",
  authenticate,
  requireRole([Role.TEACHER, Role.ADMIN]),
  async (req, res) => {
    const id = Number(req.params.id);

    if (Number.isNaN(id)) {
      return res.status(400).json({ message: "Invalid assessment id" });
    }

    const assessment = await prisma.assessment.findUnique({
      where: { id },
      include: { subject: true, class: true, term: true }
    });

    if (!assessment) {
      return res.status(404).json({ message: "Assessment not found" });
    }

    if (req.user!.role === Role.TEACHER) {
      const assignment = await prisma.teacherSubject.findFirst({
        where: {
          teacherId: req.user!.id,
          subjectId: assessment.subjectId,
          classId: assessment.classId,
          isActive: true,
        }
      });

      if (!assignment) {
        return res.status(403).json({
          message: "You are not allowed to access this assessment"
        });
      }
    }

    res.json(assessment);
  }
);

/**
 * ============================================================
 * GET SCORES
 * ============================================================
 */
router.get(
  "/:id/scores",
  authenticate,
  requireRole([Role.TEACHER]),
  async (req, res) => {
    const assessmentId = Number(req.params.id);

    const assessment = await prisma.assessment.findUnique({
      where: { id: assessmentId }
    });

    if (!assessment) {
      return res.status(404).json({ message: "Assessment not found" });
    }

    const assignment = await prisma.teacherSubject.findFirst({
      where: {
        teacherId: req.user!.id,
        subjectId: assessment.subjectId,
        classId: assessment.classId,
        isActive: true,
      }
    });

    if (!assignment) {
      return res.status(403).json({
        message: "You are not allowed to access this assessment"
      });
    }

    const students = await prisma.student.findMany({
      where: await historicalScope(prisma, assessment.classId, assessment.termId)
    });

    const scores = await prisma.assessmentScore.findMany({
      where: { assessmentId }
    });

    res.json({ assessment, students, scores });
  }
);

/**
 * ============================================================
 * SAVE SCORES
 * ============================================================
 */
router.post(
  "/:id/scores",
  authenticate,
  requireRole([Role.TEACHER]),
  async (req, res) => {
    const id = Number(req.params.id);

    const assessment = await prisma.assessment.findFirst({
      where: { id, status: "DRAFT", term: { isActive: true, isLocked: false } },
      include: { term: { select: { academicYear: true } } }
    });

    if (!assessment) {
      return res.status(404).json({ message: "Assessment not found" });
    }

    const assignment = await prisma.teacherSubject.findFirst({
      where: {
        teacherId: req.user!.id,
        subjectId: assessment.subjectId,
        classId: assessment.classId,
        isActive: true,
      }
    });

    if (!assignment) {
      return res.status(403).json({
        message: "You are not allowed to edit this assessment"
      });
    }

    const { scores } = req.body;
    if (!Array.isArray(scores) || scores.length === 0) return res.status(400).json({ message: "Scores are required" });
    const studentIds = [...new Set(scores.map((item: any) => Number(item.studentId)))];
    const classPupils = new Set((await pupilsInClassYear(prisma, assessment.classId, assessment.term.academicYear)).map((pupil: any) => pupil.id));
    if (studentIds.some((studentId) => !classPupils.has(studentId))) return res.status(400).json({ message: "Every student must be active in the assessment class" });

    await prisma.$transaction(
      scores.map((s: any) => {
        if (s.score < 0 || s.score > assessment.maxScore) {
          throw new Error(`Invalid score for student ${s.studentId}`);
        }

        return prisma.assessmentScore.upsert({
          where: {
            assessmentId_studentId: {
              assessmentId: id,
              studentId: s.studentId
            }
          },
          update: { score: s.score },
          create: {
            assessmentId: id,
            studentId: s.studentId,
            score: s.score
          }
        });
      })
    );

    await computeGradesForSubject({
      classId: assessment.classId,
      subjectId: assessment.subjectId,
      termId: assessment.termId
    });

    res.json({ message: "Scores saved successfully" });
  }
);

/**
 * ============================================================
 * SUBMIT (PATCH)
 * ============================================================
 */
router.patch(
  "/:id/submit",
  authenticate,
  requireRole([Role.TEACHER]),
  async (req, res) => {
    const id = Number(req.params.id);

    const assessment = await prisma.assessment.findUnique({
      where: { id }
    });

    if (!assessment) {
      return res.status(404).json({ message: "Assessment not found" });
    }

    const [assigned, term] = await Promise.all([
      prisma.teacherSubject.findFirst({ where: { teacherId: req.user!.id, classId: assessment.classId, subjectId: assessment.subjectId, isActive: true }, select: { id: true } }),
      prisma.term.findFirst({ where: { id: assessment.termId, classId: assessment.classId, isActive: true, isLocked: false }, select: { id: true } }),
    ]);
    if (!assigned) return res.status(403).json({ message: "You are not allowed to submit this assessment" });
    if (!term || assessment.status !== "DRAFT") return res.status(409).json({ message: "Assessment or term is locked, inactive, or already submitted" });

    const scores = await prisma.assessmentScore.count({
      where: { assessmentId: id }
    });

    if (scores === 0) {
      return res.status(400).json({ message: "No scores entered" });
    }

    await prisma.assessment.update({
      where: { id },
      data: { status: "SUBMITTED" }
    });

    await computeGradesForSubject({
      classId: assessment.classId,
      subjectId: assessment.subjectId,
      termId: assessment.termId
    });

    await generateReportCardsForClass({
      classId: assessment.classId,
      termId: assessment.termId
    });

    res.json({ message: "Assessment submitted and report cards generated" });
  }
);

/**
 * ============================================================
 * SUBMIT (POST)
 * ============================================================
 */
router.post(
  "/:id/submit",
  authenticate,
  requireRole([Role.TEACHER]),
  async (req, res) => {
    const id = Number(req.params.id);

    const assessment = await prisma.assessment.findUnique({
      where: { id }
    });

    if (!assessment) {
      return res.status(404).json({ message: "Assessment not found" });
    }

    const [assigned, term] = await Promise.all([
      prisma.teacherSubject.findFirst({ where: { teacherId: req.user!.id, classId: assessment.classId, subjectId: assessment.subjectId, isActive: true }, select: { id: true } }),
      prisma.term.findFirst({ where: { id: assessment.termId, classId: assessment.classId, isActive: true, isLocked: false }, select: { id: true } }),
    ]);
    if (!assigned) return res.status(403).json({ message: "You are not allowed to submit this assessment" });
    if (!term || assessment.status !== "DRAFT") return res.status(409).json({ message: "Assessment or term is locked, inactive, or already submitted" });

    const scores = await prisma.assessmentScore.count({
      where: { assessmentId: id }
    });

    if (scores === 0) {
      return res.status(400).json({ message: "No scores entered" });
    }

    const updated = await prisma.assessment.update({
      where: { id },
      data: { status: "SUBMITTED" }
    });

    await computeGradesForSubject({
      classId: assessment.classId,
      subjectId: assessment.subjectId,
      termId: assessment.termId
    });

    await generateReportCardsForClass({
      classId: assessment.classId,
      termId: assessment.termId
    });

    res.json(updated);
  }
);

/**
 * ============================================================
 * DELETE
 * ============================================================
 */
router.delete(
  "/:id",
  authenticate,
  requireRole([Role.TEACHER, Role.ADMIN]),
  async (req, res) => {
    const id = Number(req.params.id);

    const assessment = await prisma.assessment.findUnique({
      where: { id }
    });

    if (!assessment) {
      return res.status(404).json({ message: "Not found" });
    }

    if (req.user!.role === Role.TEACHER) {
      const assignment = await prisma.teacherSubject.findFirst({
        where: {
          teacherId: req.user!.id,
          subjectId: assessment.subjectId,
          classId: assessment.classId,
          isActive: true,
        }
      });

      if (!assignment) {
        return res.status(403).json({
          message: "You cannot delete another teacher's assessment"
        });
      }
      const mutableTerm = await prisma.term.findFirst({ where: { id: assessment.termId, classId: assessment.classId, isActive: true, isLocked: false }, select: { id: true } });
      if (!mutableTerm || assessment.status !== "DRAFT") return res.status(409).json({ message: "Submitted assessments or locked terms cannot be deleted" });
    }

    await prisma.assessment.delete({ where: { id } });

    res.json({ message: "Deleted" });
  }
);

export { router as assessmentRoutes };
