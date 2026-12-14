import { Router } from "express";
import { prisma } from "../prisma/client";
import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";
import { listPublicationTerms, previewResultPublication, publishResults } from "../services/resultPublication.service";

/** Publishing results: administrators only. */
const router = Router();
router.use(authenticate, requireRole(["ADMIN"]));

const handle = (action: (req: any) => Promise<unknown>) => async (req: any, res: any) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    return res.json(await action(req));
  } catch (error: any) {
    return res.status(error.status ?? 503).json({ message: error.status ? error.message : "Could not confirm the request. Open the preview again before retrying." });
  }
};

router.get("/", handle(() => listPublicationTerms(prisma)));
router.get("/:classId/:termId", handle((req) => previewResultPublication(prisma, Number(req.params.classId), Number(req.params.termId))));
router.post("/:classId/:termId", handle((req) => publishResults(prisma, req.user.id, { classId: Number(req.params.classId), termId: Number(req.params.termId), fingerprint: req.body?.fingerprint })));

export default router;
