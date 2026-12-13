import { Router } from "express";
import { prisma } from "../prisma/client";
import { authenticate } from "../middlewares/authMiddleware";
import { requireSchoolGradebookViewer } from "../services/schoolGradebookViewerAccess";
import { getAdminGradebook, getAdminGradebookOptions, listAdminGradebookClasses } from "../services/adminGradebook.service";

const router = Router();

router.use(authenticate, requireSchoolGradebookViewer);

router.get("/classes", async (_req, res) => {
  try {
    return res.json(await listAdminGradebookClasses(prisma));
  } catch (error) {
    (void ["SCHOOL GRADEBOOK CLASSES ERROR:",error], console.error("School operation event: schoolGradebookViewer.routes.ts"));
    return res.status(500).json({ message: "Failed to load gradebook classes" });
  }
});

router.get("/classes/:classId/options", async (req, res) => {
  const classId = Number(req.params.classId);
  if (!Number.isInteger(classId) || classId <= 0) return res.status(400).json({ message: "Invalid class id" });
  try {
    const options = await getAdminGradebookOptions(prisma, classId);
    if (!options) return res.status(404).json({ message: "Active class not found" });
    return res.json(options);
  } catch (error) {
    (void ["SCHOOL GRADEBOOK OPTIONS ERROR:",error], console.error("School operation event: schoolGradebookViewer.routes.ts"));
    return res.status(500).json({ message: "Failed to load gradebook options" });
  }
});

router.get("/teacher-subjects/:teacherSubjectId", async (req, res) => {
  const teacherSubjectId = Number(req.params.teacherSubjectId);
  const termId = Number(req.query.termId);
  if (!Number.isInteger(teacherSubjectId) || teacherSubjectId <= 0) return res.status(400).json({ message: "Invalid teacher assignment id" });
  if (!Number.isInteger(termId) || termId <= 0) return res.status(400).json({ message: "Valid termId is required" });
  try {
    const gradebook = await getAdminGradebook(prisma, teacherSubjectId, termId);
    if (!gradebook) return res.status(404).json({ message: "Gradebook selection not found" });
    return res.json(gradebook);
  } catch (error) {
    (void ["SCHOOL GRADEBOOK ERROR:",error], console.error("School operation event: schoolGradebookViewer.routes.ts"));
    return res.status(500).json({ message: "Failed to load gradebook" });
  }
});

export default router;
