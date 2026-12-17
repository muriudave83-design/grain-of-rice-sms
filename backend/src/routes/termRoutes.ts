import { Router } from "express";
import { prisma } from "../prisma/client";
import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";
import {
  getTerms,
  createTerm,
  toggleTermLock,
  updateTerm,
  deleteTerm,
  getTermDeletePreviewController,
  previewStartNewTerm,
  startNewTerm,
} from "../controllers/termController";

const router = Router();

router.post(
  "/start-new-term/preview",
  authenticate,
  requireRole(["ADMIN"]),
  previewStartNewTerm
);

router.post(
  "/start-new-term",
  authenticate,
  requireRole(["ADMIN"]),
  startNewTerm
);

/**
 * GET /api/terms
 * Get all terms
 * Access: ADMIN + TEACHER
 */
router.get(
  "/",
  authenticate,
  requireRole(["ADMIN", "TEACHER"]),
  getTerms
);

/**
 * POST /api/terms
 * Create new term
 * Access: ADMIN only
 */
router.post(
  "/",
  authenticate,
  requireRole(["ADMIN"]),
  createTerm
);

/**
 * VALIDATE TERM
 * GET /api/terms/validate
 */
router.get(
  "/validate",
  authenticate,
  async (req, res) => {
    try {
      const classId = Number(req.query.classId);
      const name = String(req.query.term);

      const term = await prisma.term.findFirst({
        where: {
          classId,
          name,
        },
      });

      // TERM NOT CONFIGURED
      if (!term) {
        return res.json({
          status: "missing",
          message: "This term has not been configured yet.",
        });
      }

      // TERM LOCKED
      if (term.isLocked) {
        return res.json({
          status: "locked",
          message: "This term is locked.",
        });
      }

      // PREPARED, NOT OPENED
      if (!term.isActive) {
        return res.json({
          status: "locked",
          message: "This term has not been opened yet.",
        });
      }

      // VALID
      return res.json({
        status: "valid",
        message: "Term is active.",
        term,
      });

    } catch (error: any) {
      (void [error], console.error("School operation event: termRoutes.ts"));

      return res.status(500).json({
        message: "Failed to validate term",
      });
    }
  }
);

/**
 * PUT /api/terms/:id/lock
 * Toggle term lock
 * Access: ADMIN only
 */
router.put(
  "/:id/lock",
  authenticate,
  requireRole(["ADMIN"]),
  toggleTermLock
);

router.get(
  "/:id/delete-preview",
  authenticate,
  requireRole(["ADMIN"]),
  getTermDeletePreviewController
);

router.put(
  "/:id",
  authenticate,
  requireRole(["ADMIN"]),
  updateTerm
);

router.delete(
  "/:id/with-data",
  authenticate,
  requireRole(["ADMIN"]),
  deleteTerm
);

export default router;
