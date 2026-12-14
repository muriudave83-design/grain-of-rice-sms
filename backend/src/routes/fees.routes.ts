import { Router } from "express";
import {
  getFees,
  createFee,
  payFee,
  deleteFee,
  updateFee, // ✅ added
} from "../controllers/fees.controller";
import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";

const router = Router();

// Every address below exposes or changes pupil records: administrators only.
router.use(authenticate, requireRole(["ADMIN"]));

router.get("/", getFees);
router.post("/", createFee);
router.put("/:id/pay", payFee);
router.put("/:id", updateFee);

// 🔥 DELETE FEE
router.delete("/:id", deleteFee);

export default router;