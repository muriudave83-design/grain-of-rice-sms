import { Router } from "express";
import { prisma } from "../prisma/client";
import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";
import { executeRollover, placePupil, previewRollover, repeatAfterMove, rolloverOptions, saveDraft } from "../services/academicRollover.service";
import { finishYear, prepareYear, previewFinish, previewYear, setTermOpen, termReminders } from "../services/academicYear.service";

const router = Router();
router.use(authenticate, requireRole(["ADMIN"]));
/** Off unless deliberately switched on, so releasing this code can never run a rollover. */
export const rolloverEnabled = () => process.env.ACADEMIC_ROLLOVER_ENABLED === "true";
router.use((_req, res, next) => { if (rolloverEnabled()) return next(); res.status(403).json({ message: "Academic year rollover is switched off." }); });

const handle = (fn: (req: any) => Promise<unknown>) => async (req: any, res: any) => {
  res.setHeader("Cache-Control", "no-store");
  try { return res.json(await fn(req)); }
  catch (error: any) { return res.status(error.status ?? 503).json({ message: error.status ? error.message : "The result is not confirmed. Refresh and check before trying again." }); }
};

router.get("/options", handle(() => rolloverOptions(prisma)));
router.get("/history", handle(() => prisma.academicRollover.findMany({ where: { status: "COMPLETED" }, orderBy: { completedAt: "desc" }, take: 20, select: { id: true, sourceYear: true, destinationYear: true, status: true, completedAt: true, result: true, actor: { select: { name: true } } } })));
router.post("/year/preview", handle((req) => previewYear(prisma, req.body)));
router.post("/year/prepare", handle((req) => prepareYear(prisma, req.user.id, req.body)));
router.post("/term/reminders", handle((req) => termReminders(prisma, req.body)));
router.post("/term/open", handle((req) => setTermOpen(prisma, req.user.id, req.body, true)));
router.post("/term/close", handle((req) => setTermOpen(prisma, req.user.id, req.body, false)));
router.post("/year/finish/preview", handle((req) => previewFinish(prisma, req.body)));
router.post("/year/finish", handle((req) => finishYear(prisma, req.user.id, req.body)));
router.post("/draft", handle((req) => saveDraft(prisma, req.user.id, req.body)));
router.post("/repeat", handle((req) => repeatAfterMove(prisma, req.user.id, req.body)));
router.post("/place", handle((req) => placePupil(prisma, req.user.id, req.body)));
router.post("/preview", handle((req) => previewRollover(prisma, req.user.id, req.body?.commandId, req.body?.plan)));
router.post("/:id/execute", handle((req) => executeRollover(prisma, req.user.id, req.params.id, { previewHash: req.body?.previewHash, confirmation: req.body?.confirmation, acknowledged: req.body?.acknowledged })));
router.get("/:id", handle(async (req) => {
  const op = await prisma.academicRollover.findUnique({ where: { id: req.params.id } });
  if (!op) throw Object.assign(new Error("Preview not found"), { status: 404 });
  return op;
}));
export default router;
