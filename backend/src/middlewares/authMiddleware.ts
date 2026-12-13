import {jwtSecret} from "../utils/jwtConfiguration";
import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { Role } from "@prisma/client";
import { prisma } from "../prisma/client";

interface JwtPayload {
  id: number;
  email: string;
  role: Role;
  authVersion?: number;
  purpose?: string;
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const tokenFromCookie = req.cookies?.access_token;
  const tokenFromHeader = req.headers.authorization?.split(" ")[1];
  const token = tokenFromHeader || tokenFromCookie;

  // ✅ STRICT: No token → reject
  if (!token) {
    console.warn("❌ No token provided");
    return res.status(401).json({
      message: "Authentication required",
    });
  }

  try {
    const secret = jwtSecret();
    const decoded = jwt.verify(token, secret) as JwtPayload;

    if(decoded.purpose)return res.status(401).json({message:"Sign in required"});
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
    });

    // ✅ STRICT: User must exist
    if (!user) {
      console.warn("❌ User not found");
      return res.status(401).json({
        message: "Invalid user",
      });
    }

    if(user.authVersion !== (decoded.authVersion??0))return res.status(401).json({message:"Session expired. Sign in again."});
    if(user.mustChangePassword)return res.status(403).json({message:"Change your password before continuing."});
    if (user.isActive === false || user.isArchived === true) {
      return res.status(403).json({
        message: "Account is deactivated.",
      });
    }

    // ✅ CLEAN USER CONTEXT (NO RELATIONS)
    req.user = {
      id: user.id,
      email: user.email,
      role: user.role,
    };

    return next();

  } catch (error) {
    console.warn("❌ Invalid or expired token");
    return res.status(401).json({
      message: "Invalid or expired token",
    });
  }
}
