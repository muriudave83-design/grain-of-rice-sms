import {randomBytes} from "node:crypto";
import {issueAccountAccess} from "../services/accountAccess.service";
import { Router } from "express";
import { yearForNewEnrollment } from "../services/yearEnrollment.service";
import bcrypt from "bcryptjs";
import { prisma } from "../prisma/client";
import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";
import {
  listUsers,
  archiveUser,
  restoreUser,
  updateUser,
} from "../controllers/admin.users.controller";
import { hashPassword, normalizeEmail } from "../utils/password";
import { generatePupilPassword } from "../utils/generatedPassword";
import { attachStudentAccount } from "../services/studentAccount.service";
import { getTeacherPermanentDeletePreview, permanentlyDeleteTeacher } from "../services/permanentTestDataDeletion.service";

const router = Router();

/** The optional details of a parent, as typed on the parent form. */
const contactDetails = (body: any) =>
  Object.fromEntries(["phone", "address", "city", "relationship", "notes"].flatMap((key) => (typeof body?.[key] === "string" && body[key].trim() ? [[key, body[key].trim()]] : [])));

/**
 * Utility: Generate temporary password
 */
function generateTempPassword() { return randomBytes(32).toString("base64url"); }

/**
 * ✅ GET /api/admin/stats
 */
router.get(
  "/stats",
  authenticate,
  requireRole(["ADMIN"]),
  async (_req, res) => {
    try {
      const [students, teachers, parents, classes] = await Promise.all([
        prisma.student.count(),
        prisma.user.count({ where: { role: "TEACHER" } }),
        prisma.user.count({ where: { role: "PARENT" } }),
        prisma.class.count(),
      ]);

      return res.json({
        students,
        teachers,
        parents,
        classes,
      });
    } catch (error) {

      return res.status(500).json({ message: "Failed to load stats" });
    }
  }
);

/**
 * ✅ GET /api/admin/users
 */
router.get(
  "/users",
  authenticate,
  requireRole(["ADMIN"]),
  listUsers
);

/**
 * ✏️ PATCH /api/admin/users/:id (Update user)
 */
router.patch(
  "/users/:id",
  authenticate,
  requireRole(["ADMIN"]),
  updateUser
);

/**
 * 🗂️ PATCH /api/admin/users/:id/archive
 */
router.patch(
  "/users/:id/archive",
  authenticate,
  requireRole(["ADMIN"]),
  archiveUser
);

/**
 * PATCH /api/admin/users/:id/restore
 */
router.patch(
  "/users/:id/restore",
  authenticate,
  requireRole(["ADMIN"]),
  restoreUser
);

/**
 * 🔐 PATCH /api/admin/users/:id/reset-password
 */
router.patch(
  "/users/:id/reset-password",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      const userId = Number(req.params.id);

      if (!userId) {
        return res.status(400).json({ message: "Invalid user ID" });
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      if (!req.user) {
        return res.status(401).json({
          message: "Unauthorized",
        });
      }

      if (req.user.id === userId) {
        return res.status(400).json({
          message: "You cannot reset your own password here",
        });
      }

      return res.json({message:"Deliver this private single-use link directly to the account owner.",...await issueAccountAccess(prisma,userId,"RESET",req.user.id)});
    } catch (error: any) {
      if (error.status) return res.status(error.status).json({ message: error.message });

      return res.status(500).json({
        message: "Failed to reset password",
      });
    }
  }
);

/**
 * POST /api/admin/users/teacher
 */
router.post(
  "/users/teacher",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      const { name } = req.body;
      const password=generateTempPassword();
      const email = typeof req.body.email === "string"
        ? normalizeEmail(req.body.email)
        : "";

      if (!name || !email || !password) {
        return res.status(400).json({ message: "Missing fields" });
      }

      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        return res.status(400).json({ message: "User already exists" });
      }

      const hashedPassword = await bcrypt.hash(password, 10);

      const user = await prisma.user.create({
        data: {
          name,
          email,
          password: hashedPassword,
          role: "TEACHER",
          mustChangePassword: true,
        },
        select: { id: true, name: true, email: true, role: true },
      });

      return res.status(201).json({...user,...await issueAccountAccess(prisma,user.id,"ACTIVATE",req.user!.id)});
    } catch (error: any) {

      return res.status(400).json({ message: error.message });
    }
  }
);

router.get(
  "/users/:id/permanent-delete-preview",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      res.json(await getTeacherPermanentDeletePreview(prisma, Number(req.params.id), req.user!.id));
    } catch (error) {
      res.status((error as any).status || 500).json({ message: (error as any).message || "Failed to preview permanent deletion" });
    }
  },
);

router.delete(
  "/users/:id/permanent",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      const preview = await permanentlyDeleteTeacher(prisma, Number(req.params.id), req.user!.id, req.body?.confirmation);
      res.json({ message: "Teacher permanently deleted", preview });
    } catch (error) {
      res.status((error as any).status || 500).json({ message: (error as any).message || "Failed to permanently delete Teacher", preview: (error as any).preview });
    }
  },
);

/**
 * CREATE ADMIN
 */
router.post(
  "/users/admin",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      const { name } = req.body;
      const password=generateTempPassword();
      const email = typeof req.body.email === "string"
        ? normalizeEmail(req.body.email)
        : "";

      if (!name || !email || !password) {
        return res.status(400).json({ message: "Missing fields" });
      }

      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        return res.status(409).json({ message: "User already exists" });
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const user = await prisma.user.create({
        data: {
          name: name.trim(),
          email,
          password: hashedPassword,
          role: "ADMIN",
          mustChangePassword: true,
        },
        select: { id: true, name: true, email: true, role: true },
      });

      return res.status(201).json({...user,...await issueAccountAccess(prisma,user.id,"ACTIVATE",req.user!.id)});
    } catch (error: any) {

      return res.status(400).json({ message: error.message });
    }
  }
);

/**
 * ✅ CREATE ATTENDANCE OFFICER
 */
router.post(
  "/users/attendance-officer",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      const { name } = req.body;
      const password=generateTempPassword();
      const email = typeof req.body.email === "string"
        ? normalizeEmail(req.body.email)
        : "";

      if (!name || !email || !password) {
        return res.status(400).json({
          message: "Missing fields",
        });
      }

      const existing =
        await prisma.user.findUnique({
          where: { email },
        });

      if (existing) {
        return res.status(400).json({
          message: "User already exists",
        });
      }

      const hashedPassword =
        await bcrypt.hash(password, 10);

      const user = await prisma.user.create({
        data: {
          name,
          email,
          password: hashedPassword,
          role: "ATTENDANCE_OFFICER",
          mustChangePassword: true,
        },
        select: { id: true, name: true, email: true, role: true },
      });

      return res.status(201).json({...user,...await issueAccountAccess(prisma,user.id,"ACTIVATE",req.user!.id)});
    } catch (error: any) {


      return res.status(400).json({
        message: error.message,
      });
    }
  }
);

/**
 * ✅ CREATE PARENT (USER + PARENT LINKED)
 */
router.post(
  "/users/parent",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      const { name } = req.body;
      const password=generateTempPassword();
      const email = typeof req.body.email === "string"
        ? normalizeEmail(req.body.email)
        : "";

      if (!name || !email || !password) {
        return res.status(400).json({ message: "Missing fields" });
      }

      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        return res.status(400).json({ message: "User already exists" });
      }

      const hashedPassword = await bcrypt.hash(password, 10);

      const user = await prisma.user.create({
        data: {
          name,
          email,
          password: hashedPassword,
          role: "PARENT",
          mustChangePassword: true,

          parent: {
            create: {
              name,
              email, // keep consistent
              ...contactDetails(req.body),
            },
          },
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          parent: true,
        },
      });

      return res.status(201).json({...user,...await issueAccountAccess(prisma,user.id,"ACTIVATE",req.user!.id)});
    } catch (error: any) {

      return res.status(400).json({ message: error.message });
    }
  }
);

/** Gives a sign-in to a parent who was added without one. Their details and children stay as they are. */
router.post(
  "/parents/:id/sign-in",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      const parent = await prisma.parent.findUnique({ where: { id: String(req.params.id) } });
      if (!parent || parent.isArchived) return res.status(404).json({ message: "Parent not found" });
      if (parent.userId) return res.status(409).json({ message: "This parent already has a sign-in." });

      const email = normalizeEmail(typeof req.body.email === "string" && req.body.email ? req.body.email : parent.email || "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ message: "Save an email address for this parent first." });
      if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) return res.status(409).json({ message: "Someone already signs in with this email address." });

      const password = await bcrypt.hash(generateTempPassword(), 10);
      const user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: { name: parent.name, email, password, role: "PARENT", mustChangePassword: true },
          select: { id: true, name: true, email: true },
        });
        const linked = await tx.parent.updateMany({ where: { id: parent.id, userId: null }, data: { userId: created.id, email } });
        if (linked.count !== 1) throw new Error("This parent already has a sign-in.");
        return created;
      });
      return res.status(201).json({ ...user, ...(await issueAccountAccess(prisma, user.id, "ACTIVATE", req.user!.id)) });
    } catch (error) {
      console.error("School operation event: admin.users.routes.ts");
      return res.status(500).json({ message: "The sign-in could not be made. Reload the page before trying again." });
    }
  }
);

/**
 * ✅ CREATE STUDENT (USER + STUDENT LINKED)
 */
router.post(
  "/users/student",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
      const firstName = text(req.body.firstName);
      const lastName = text(req.body.lastName);
      const admissionNo = text(req.body.admissionNo);
      const dob = text(req.body.dob) ? new Date(text(req.body.dob)) : null;

      if (!firstName || !admissionNo || !Number(req.body.classId)) {
        return res.status(400).json({
          message: "First name, admission number and class are required",
        });
      }
      if (dob && Number.isNaN(dob.getTime())) return res.status(400).json({ message: "Enter a valid date of birth" });

      const schoolClass = await prisma.class.findFirst({
        where: { id: Number(req.body.classId), isArchived: false },
        select: { id: true, name: true },
      });
      if (!schoolClass) return res.status(400).json({ message: "Active Class not found" });
      if (await prisma.student.findUnique({ where: { admissionNo }, select: { id: true } })) {
        return res.status(409).json({ message: "Student with this admission number already exists." });
      }

      const password = generatePupilPassword();
      const passwordHash = await hashPassword(password);
      const student = await prisma.$transaction(async (tx) => {
        const created = await tx.student.create({ data: { firstName, lastName, admissionNo, dob, classId: schoolClass.id } });
        await tx.studentClassEnrollment.create({
          data: {
            studentId: created.id,
            classId: schoolClass.id,
            classNameSnapshot: schoolClass.name,
            academicYear: await yearForNewEnrollment(tx),
            startedAt: new Date(),
            status: "CURRENT",
            source: "ADMISSION",
          },
        });
        await attachStudentAccount(tx, req.user!.id, created, passwordHash);
        return created;
      });

      return res.status(201).json({
        student: { id: student.id, firstName, lastName, admissionNo, classId: schoolClass.id },
        slip: { studentId: student.id, name: `${firstName} ${lastName}`.trim(), admissionNo, className: schoolClass.name, password },
      });
    } catch (error: any) {
      if (error.code === "P2002") return res.status(409).json({ message: "Student with this admission number already exists." });

      return res.status(500).json({
        message: "Failed to create student user",
      });
    }
  }
);

/**
 * 🔗 POST /api/admin/students/:studentId/link-user
 * (KEEP — useful fallback)
 */
router.post(
  "/students/:studentId/link-user",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      const studentId = Number(req.params.studentId);
      const userId = Number(req.body.userId);

      if (!studentId || !userId) {
        return res.status(400).json({ message: "Invalid input" });
      }

      const [student, user] = await Promise.all([
        prisma.student.findUnique({ where: { id: studentId } }),
        prisma.user.findUnique({ where: { id: userId } }),
      ]);

      if (!student) {
        return res.status(404).json({ message: "Student not found" });
      }

      if (!user || user.role !== "STUDENT") {
        return res.status(400).json({
          message: "User must exist and have STUDENT role",
        });
      }

      if (student.userId) {
        return res.status(409).json({
          message: "Student already linked",
        });
      }

      const alreadyLinked = await prisma.student.findFirst({
        where: { userId },
      });

      if (alreadyLinked) {
        return res.status(409).json({
          message: "User already linked to another student",
        });
      }

      await prisma.student.update({
        where: { id: studentId },
        data: { userId },
      });

      return res.json({
        message: "Student successfully linked to user",
      });
    } catch (error) {

      return res.status(500).json({
        message: "Failed to link user",
      });
    }
  }
);

export default router;
