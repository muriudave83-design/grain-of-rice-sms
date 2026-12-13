import {authThrottle} from "../middlewares/authThrottle";
import {completeAccountAccess} from "../services/accountAccess.service";
import {prisma} from "../prisma/client";
import { Router } from "express";
import {
  registerUser,
  loginUser,
  changePassword,
} from "../controllers/authController";
import { authenticate } from "../middlewares/authMiddleware";

const router = Router();

// ======================================================
// AUTH — REGISTER
// POST /api/auth/register
// ======================================================
router.post("/register", registerUser);

// ======================================================
// AUTH — LOGIN
// POST /api/auth/login
// ======================================================
router.post("/login", authThrottle, loginUser);

// ======================================================
// AUTH — CURRENT USER
// GET /api/auth/me
// ======================================================
router.get("/me", authenticate, (req, res) => {
  return res.json(req.user);
});

// ======================================================
// AUTH — CHANGE PASSWORD
// PATCH /api/auth/change-password
// ======================================================
router.patch(
  "/change-password",
  authThrottle,
  changePassword
);

router.post("/complete-account",authThrottle,async(req,res)=>{try{res.setHeader("Cache-Control","no-store");return res.json(await completeAccountAccess(prisma,req.body?.token,req.body?.password));}catch(e:any){return res.status(e.status??400).json({message:e.status?e.message:"Link could not be used. Request a new link."});}});
router.post("/request-recovery",authThrottle,(_req,res)=>res.json({message:"Ask the school administrator for a private, single-use recovery link. Do not share your password."}));
export default router;
