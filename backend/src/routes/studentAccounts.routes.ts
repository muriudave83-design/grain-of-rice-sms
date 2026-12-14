import { Router } from "express";
import { prisma } from "../prisma/client";
import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";
import { createStudentAccounts, listStudentAccounts, resetStudentPassword, setStudentAccountActive } from "../services/studentAccount.service";

/** Pupil accounts: administrators only. Passwords appear once, in the reply that creates them. */
const router = Router();
router.use(authenticate, requireRole(["ADMIN"]));

const handle = (action: (req: any) => Promise<unknown>) => async (req: any, res: any) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    return res.json(await action(req));
  } catch (error: any) {
    return res.status(error.status ?? 503).json({ message: error.status ? error.message : "Could not confirm the request. Reload the list before trying again." });
  }
};

router.get("/", handle((req) => listStudentAccounts(prisma, Number(req.query.classId) || undefined)));
router.post("/", handle((req) => createStudentAccounts(prisma, req.user.id, { classId: req.body?.classId, studentIds: req.body?.studentIds })));
router.post("/:studentId/reset-password", handle((req) => resetStudentPassword(prisma, req.user.id, Number(req.params.studentId))));
router.post("/:studentId/active", handle((req) => setStudentAccountActive(prisma, req.user.id, Number(req.params.studentId), req.body?.active)));

export default router;
