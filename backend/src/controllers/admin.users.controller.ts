import {randomBytes} from "node:crypto";
import {issueAccountAccess,safeUserSelect} from "../services/accountAccess.service";
import { Request, Response } from "express";
import bcrypt from "bcrypt";
import { prisma } from "../prisma/client";
import { createAuditLog } from "../services/auditLog.service";
import { Role, AuditAction } from "@prisma/client";

/**
 * ADMIN: List Users
 * GET /api/admin/users
 */
export const listUsers = async (
  req: Request,
  res: Response
) => {
  try {
    const roleQuery =
      req.query.role as string | undefined;

    const role: Role | undefined =
      roleQuery &&
      Object.values(Role).includes(
        roleQuery as Role
      )
        ? (roleQuery as Role)
        : undefined;

    const users = await prisma.user.findMany({
      where: role ? { role } : undefined,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        lastLoginAt: true,
        mustChangePassword: true,
        isActive: true,
        isArchived: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return res.json(users);
  } catch (err) {


    return res
      .status(500)
      .json({
        message: "Failed to fetch users",
      });
  }
};

/**
 * 🗂️ ADMIN: Archive User (Soft Delete)
 * PATCH /api/admin/users/:id/archive
 */
export const archiveUser = async (
  req: Request,
  res: Response
) => {
  try {
    const userId = Number(req.params.id);

    if (!req.user) {
      return res
        .status(401)
        .json({ message: "Unauthorized" });
    }

    const currentAdminId = req.user.id;

    if (!userId) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    if (userId === currentAdminId) {
      return res.status(400).json({
        message:
          "You cannot archive your own account.",
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(404).json({
        message: "User not found.",
      });
    }

    if (user.role === "ADMIN") {
      const adminCount =
        await prisma.user.count({
          where: {
            role: "ADMIN",
            isArchived: false,
          },
        });

      if (adminCount <= 1) {
        return res.status(400).json({
          message:
            "Cannot archive the last active ADMIN.",
        });
      }
    }

    // Archiving never restores: pressing it twice, or on an old list, must not give access back.
    const archived = await prisma.user.updateMany({
      where: { id: userId, isArchived: false },
      data: { isArchived: true, isActive: false, authVersion: { increment: 1 } },
    });
    if (archived.count !== 1) {
      return res.status(409).json({ message: "This person is already archived. Use Restore to give access back." });
    }

    await createAuditLog({
      action: AuditAction.USER_UPDATED,
      entityType: "User",
      entityId: String(user.id),
      actorUserId: String(currentAdminId),
      actorRole: req.user.role,
      metadata: {
        archived: true,
      },
    });

    return res.json({
      message: "User archived successfully.",
    });
  } catch (error) {


    return res.status(500).json({
      message: "Failed to archive user.",
    });
  }
};

/**
 * ADMIN: Restore an archived user
 * PATCH /api/admin/users/:id/restore
 */
export const restoreUser = async (req: Request, res: Response) => {
  try {
    const userId = Number(req.params.id);
    if (!req.user) return res.status(401).json({ message: "Unauthorized" });
    if (!Number.isSafeInteger(userId) || userId <= 0) return res.status(400).json({ message: "Invalid user ID" });

    const pupil = await prisma.student.findFirst({ where: { userId, isArchived: true }, select: { id: true } });
    if (pupil) return res.status(409).json({ message: "This pupil is archived. Restore the pupil from the Archived page." });

    const restored = await prisma.user.updateMany({
      where: { id: userId, isArchived: true },
      data: { isArchived: false, isActive: true },
    });
    if (restored.count !== 1) return res.status(409).json({ message: "This person is not archived." });

    await createAuditLog({
      action: AuditAction.USER_UPDATED,
      entityType: "User",
      entityId: String(userId),
      actorUserId: String(req.user.id),
      actorRole: req.user.role,
      metadata: { archived: false },
    });
    return res.json({ message: "User restored successfully." });
  } catch (error) {
    return res.status(500).json({ message: "Failed to restore user." });
  }
};

/**
 * 🔐 ADMIN: Reset User Password
 * PATCH /api/admin/users/:id/reset-password
 */
export const resetUserPassword = async (
  req: Request,
  res: Response
) => {
  try {
    const userId = Number(req.params.id);

    if (!userId) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    if (!req.user) {
      return res
        .status(401)
        .json({ message: "Unauthorized" });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    if (user.id === req.user.id) {
      return res.status(400).json({
        message:
          "You cannot reset your own password.",
      });
    }

    return res.json({message:"Deliver the private recovery link directly to the account owner.",...await issueAccountAccess(prisma,userId,"RESET",req.user.id)});
  } catch (error) {


    return res.status(500).json({
      message: "Failed to reset password",
    });
  }
};

/**
 * INTERNAL HELPER
 */
async function createUserInternal(
  req: Request,
  res: Response,
  role:
    | "TEACHER"
    | "PARENT"
    | "STUDENT"
    | "ATTENDANCE_OFFICER"
) {
  try {
    // ✅ FIXED: accept password instead of tempPassword
    const { name } = req.body;
    const password=randomBytes(32).toString("base64url");

    const tempPassword = password;

    // ✅ Normalize email to lowercase
    const email =
      req.body.email?.toLowerCase();

    // ✅ FIXED validation
    if (!name || !email || !password) {
      return res.status(400).json({
        message: "Missing required fields",
      });
    }

    if (!req.user) {
      return res
        .status(401)
        .json({ message: "Unauthorized" });
    }

    const existing =
      await prisma.user.findUnique({
        where: { email },
      });

    if (existing) {
      return res.status(409).json({
        message: "User already exists",
      });
    }

    const hashedPassword =
      await bcrypt.hash(tempPassword, 10);

    const user = await prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        role,
        mustChangePassword: true,
      },
    });

    await createAuditLog({
      action: AuditAction.USER_CREATED,
      entityType: "User",
      entityId: String(user.id),
      actorUserId: String(req.user.id),
      actorRole: req.user.role,
      metadata: {
        role,
        email,
      },
    });

    return res.status(201).json({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      ...await issueAccountAccess(prisma,user.id,"ACTIVATE",req.user!.id),
    });
  } catch (error) {


    return res.status(500).json({
      message: "Failed to create user",
    });
  }
}

/**
 * ADMIN: Create Teacher
 */
export async function createTeacher(
  req: Request,
  res: Response
) {
  return createUserInternal(
    req,
    res,
    "TEACHER"
  );
}

/**
 * ADMIN: Create Parent
 */
export async function createParent(
  req: Request,
  res: Response
) {
  return createUserInternal(
    req,
    res,
    "PARENT"
  );
}

/**
 * ADMIN: Create Student
 */
export async function createStudent(
  req: Request,
  res: Response
) {
  return createUserInternal(
    req,
    res,
    "STUDENT"
  );
}

/**
 * ADMIN: Create Attendance Officer
 */
export async function createAttendanceOfficer(
  req: Request,
  res: Response
) {
  return createUserInternal(
    req,
    res,
    "ATTENDANCE_OFFICER"
  );
}

/**
 * ✏️ ADMIN: Update User (Edit Name / Email)
 * PATCH /api/admin/users/:id
 */
export const updateUser = async (
  req: Request,
  res: Response
) => {
  try {
    const userId = Number(req.params.id);

    const { name, email } = req.body;

    if (!userId) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    if (!req.user) {
      return res
        .status(401)
        .json({ message: "Unauthorized" });
    }

    // Normalize email
    const normalizedEmail =
      email?.toLowerCase();

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    // Prevent duplicate email
    if (
      normalizedEmail &&
      normalizedEmail !== user.email
    ) {
      const existing =
        await prisma.user.findUnique({
          where: {
            email: normalizedEmail,
          },
        });

      if (existing) {
        return res.status(409).json({
          message: "Email already in use",
        });
      }
    }

    const updatedUser =
      await prisma.user.update({
        select:safeUserSelect,
        where: { id: userId },
        data: {
          name: name ?? user.name,
          email:
            normalizedEmail ?? user.email,
        },
      });

    await createAuditLog({
      action: AuditAction.USER_UPDATED,
      entityType: "User",
      entityId: String(user.id),
      actorUserId: String(req.user.id),
      actorRole: req.user.role,
      metadata: {
        updatedFields: {
          name,
          email,
        },
      },
    });

    return res.json({
      message: "User updated successfully",
      user: updatedUser,
    });
  } catch (error) {


    return res.status(500).json({
      message: "Failed to update user",
    });
  }
};
