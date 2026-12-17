import {historicalTeacherAllowed} from "../services/historicalEnrollment.service";
import { notPrepared } from "../services/yearEnrollment.service";
import { Router } from "express";
import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";
import prisma from "../prisma";
import { generateTranscripts } from "../controllers/teacher.controller";
import { assertNotCombinedChild, CombinedTeachingGroupError } from "../services/combinedTeachingGroup.service";
import { activeHandoverForAssignment, TeacherSubjectHandoverError } from "../services/teacherSubjectHandover.service";
import { getGradeDescription, getLetterGrade } from "../utils/gradeDescriptions";
import {
  addTeacherDiscipline,
  getTeacherDiscipline,
  getTeacherDisciplineStudents,
  getTeacherDisciplineTerms,
} from "../controllers/teacherDiscipline.controller";

import {
  getTeacherSubjects,
  getTeacherClasses,
  getGradebook,
  upsertScore,
  createAssignment,
  deleteAssignment,
  updateAssignment,
  updateAssignmentMaximumPoints,
  getClassStudents,
  reorderAssignments,
  bulkUpdateScores,
  getReportData,
  saveReportComment,
  publishFinalGrades,
} from "../controllers/teacher.controller";

const router = Router();

router.use(authenticate, requireRole(["TEACHER"]));

//
// 📚 TEACHER CORE ROUTES
//

router.get("/classes", getTeacherClasses);
router.get("/subjects", getTeacherSubjects);
router.get("/gradebook/:id", getGradebook);
router.get("/class/:classId/students", getClassStudents);

router.get("/discipline/students", getTeacherDisciplineStudents);
router.get("/discipline/terms", getTeacherDisciplineTerms);
router.get("/discipline", getTeacherDiscipline);
router.post("/discipline", addTeacherDiscipline);

//
// 🧾 REPORTS
//
router.post("/report/comment", saveReportComment);
router.get("/report/:classId", getReportData);

//
// 🧱 FINAL GRADES (FIXED)
//
router.get("/final-grades/:classId", async (req, res) => {
  try {
    const { classId } = req.params;
    const { termId } = req.query;

    if (!termId) {
      return res.status(400).json({ message: "termId required" });
    }

    // ✅ REUSE EXISTING REPORT LOGIC
    const mockReq: any = {
      params: { classId },
      query: { termId },
      user: req.user,
    };

    let jsonData: any = [];
    let responseStatus = 200;

    const mockRes: any = {
      json: (data: any) => {
        jsonData = data;
        return mockRes;
      },
      status: (status: number) => {
        responseStatus = status;
        return mockRes;
      },
    };

    await getReportData(mockReq, mockRes);

    if (!Array.isArray(jsonData)) {
      return res.status(responseStatus).json(jsonData);
    }

    const results = jsonData.map((student: any) => {
      const subjects = student.subjects || [];

      if (subjects.length === 0) {
        return {
          studentId: student.studentId,
          name: student.name,
          admissionNo: student.admissionNo,
          average: null,
          letter: null,
          gradeDescription: null,
          subjects: [],
          isComplete: false,
          remarks: "",
        };
      }

      const isComplete = subjects.every((subject: any) => subject.finalGrade !== null && subject.finalGrade !== undefined);
      if (!isComplete) {
        return {
          studentId: student.studentId,
          name: student.name,
          admissionNo: student.admissionNo,
          average: null,
          letter: null,
          gradeDescription: null,
          subjects: subjects.map((subject: any) => subject.subjectName),
          isComplete: false,
          reviewRequired: subjects.some((subject: any) => subject.completenessState === "REVIEW_REQUIRED"),
          remarks: "",
        };
      }

      const avg =
        subjects.reduce(
          (sum: number, s: any) => sum + s.finalGrade,
          0
        ) / subjects.length;
      const rounded = Number(avg.toFixed(1));

      const letter = getLetterGrade(rounded);
      return {
        studentId: student.studentId,
        name: student.name,
        admissionNo: student.admissionNo,
        average: rounded,
        letter,
        gradeDescription: getGradeDescription(letter),
        subjects: subjects.map((subject: any) => subject.subjectName),
        isComplete: true,
        reviewRequired: false,
        remarks: "",
      };
    });

    res.json(results);

  } catch (err) {
    (void ["FINAL GRADES ERROR:",err], console.error("School operation event: teacher.routes.ts"));
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/final-grades/:classId/publish", publishFinalGrades);

//
// 🧱 SCORES
//
router.post("/score", upsertScore);
router.post("/score/bulk", bulkUpdateScores);

//
// 🧱 ASSIGNMENTS
//
router.post("/class/:classId/assignment", createAssignment);
router.post("/assignment", createAssignment);
router.delete("/assignment/:id", deleteAssignment);
router.put("/assignment/reorder", reorderAssignments);
router.put("/assignment/:id", updateAssignment);
router.patch("/assignment/:id/max-points", updateAssignmentMaximumPoints);

router.post("/transcript/generate", generateTranscripts);

//
// 🔒 LOCK / UNLOCK
//
router.put("/assignment/:id/lock", async (req, res) => {
  try {
    const { id } = req.params;
    const { isLocked } = req.body;

    if (typeof isLocked !== "boolean") {
      return res.status(400).json({ message: "isLocked must be a boolean" });
    }

    const owned = await prisma.assignment.findFirst({
      where: { id: Number(id) },
      select: {
        id: true, isLocked: true,
        termId: true,
        term: { select: { isLocked: true, isActive: true } },
        teacherSubject: { select: { subjectId: true, classId: true } },
      },
    });
    if (!owned) {
      return res.status(404).json({ message: "Assignment not found" });
    }
    await activeHandoverForAssignment(prisma, req.user!.id, owned.id);
    await assertNotCombinedChild(prisma, [owned.id]);

    if (owned.term.isLocked || !owned.term.isActive) {
      return res.status(409).json({ message: "Assignment term is locked or inactive" });
    }

    if (!isLocked) {
      const publishedGrade = await prisma.grade.findFirst({
        where: {
          subjectId: owned.teacherSubject.subjectId,
          termId: owned.termId,
          student: { grades:{some:{termId:owned.termId,term:{classId:owned.teacherSubject.classId}}} },
        },
        select: { id: true },
      });
      if (publishedGrade) {
        return res.status(409).json({
          message: "Published final-grade assignments cannot be unlocked",
        });
      }
    }

    const assignment = await prisma.assignment.update({
      where: { id: owned.id },
      data: { isLocked },
    });

    res.json({ isLocked: assignment.isLocked });
  } catch (err) {
    if (err instanceof TeacherSubjectHandoverError) return res.status(err.status).json({ message: err.message });
    if (err instanceof CombinedTeachingGroupError) return res.status(err.status).json({ message: err.message });
    (void ["Lock toggle error:",err], console.error("School operation event: teacher.routes.ts"));
    res.status(500).json({ message: "Failed to toggle lock" });
  }
});

//
// 🧱 TERMS
//
router.get("/terms/:classId", async (req, res) => {
  try {
    const classId = Number(req.params.classId);

    if (!classId) {
      return res.status(400).json({ error: "Invalid classId" });
    }

    // ✅ STEP 1 — VERIFY CLASS EXISTS
    const assigned = await prisma.teacherSubject.findFirst({
      where: { classId, teacherId: req.user!.id, isActive: true, class: { isArchived: false } },
      select: { id: true },
    });

    // ✅ STEP 2 — FETCH TERMS
    const terms = await prisma.term.findMany({
      where: { classId, ...notPrepared },
      orderBy: [
        { academicYear: "asc" },
        { createdAt: "asc" },
      ],
    });

    if (!assigned) {
      // A former teacher may view, never change, the terms they taught.
      const taught = [];
      for (const term of terms) if (await historicalTeacherAllowed(prisma, req.user!.id, classId, term.id)) taught.push({ ...term, readOnly: true });
      return taught.length ? res.json(taught) : res.status(403).json({ error: "Not assigned to this class" });
    }

    if (terms.length === 0) {
      return res.status(404).json({
        error: "No term is configured for this class. Contact an administrator.",
      });
    }

    res.json(terms);
  } catch (err) {
    (void ["Fetch terms error:",err], console.error("School operation event: teacher.routes.ts"));
    res.status(500).json({ error: "Failed to fetch terms" });
  }
});

export default router;
