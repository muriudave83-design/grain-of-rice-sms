import { Router } from "express";
import {
  getSponsorships,
  createSponsorship,
  deleteSponsorship,
  updateSponsorship, // ✅ ADD THIS
} from "../controllers/sponsorship.controller";
import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";

const router = Router();

// Every address below exposes or changes pupil records: administrators only.
router.use(authenticate, requireRole(["ADMIN"]));

router.get("/", getSponsorships);
router.post("/", createSponsorship);
router.delete("/:id", deleteSponsorship);
router.put("/:id", updateSponsorship);

export default router;