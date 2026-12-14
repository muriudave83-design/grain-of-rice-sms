import {studentOverview} from "../services/studentPortal.service";
import {safeUserSelect} from "../services/accountAccess.service";
import { Router } from "express";
import { AttendanceSessionStatus } from "@prisma/client";
import { prisma } from "../prisma/client";
import { authenticate } from "../middlewares/authMiddleware";
import { requireRole } from "../middlewares/rolesMiddleware";
import { authorizeStudentAccess } from "../middlewares/ownershipMiddleware";
import { getStudentTranscript, updateHealth } from "../controllers/student.controller";
import { summarizeAttendanceDays } from "../services/attendance/attendanceDomain";
import { loadReportAttendance } from "../services/attendance/reportAttendance.service";
import { getOperationalStudentForUser } from "../services/studentOperational.service";

const router = Router();
// ✅ TEST ROUTE (NO AUTH)
router.get("/test", (_req, res) => {
  res.json({ message: "student routes working ✅" });
});

router.get(
  "/me",
  authenticate,
  requireRole(["STUDENT"]),
  async (req, res) => {
    try {
      return res.json(await getOperationalStudentForUser(prisma, req.user!.id));
    } catch (error) {
      return res.status((error as any).status || 500).json({
        message: (error as any).message || "Failed to load Student application",
      });
    }
  },
);

// ✅ Student transcript route (TEMP: no ownership check)
router.get(
  "/:id/transcript",
  authenticate,
  requireRole(["ADMIN","TEACHER"]),
  getStudentTranscript
);

// Create student (Admin + Teacher)
router.post(
  "/",
  authenticate,
  requireRole(["ADMIN", "TEACHER"]),
  async (req, res) => {
    try {



      let { firstName, lastName, classId, admissionNo, dob, userId } = req.body;

      // Attaching a login decides whose records it opens: administrators only.
      if (userId && req.user!.role !== "ADMIN") {
        return res.status(403).json({ message: "Only an administrator can attach a login to a pupil" });
      }

      // ✅ Normalize types (CRITICAL FIX)
      classId = classId ? Number(classId) : null;
      userId = userId ? Number(userId) : null;



      // ✅ VALIDATION (prevents 500 crashes)
      if (!firstName || !lastName) {
        return res.status(400).json({
          message: "firstName and lastName are required",
        });
      }

      if (!classId || isNaN(classId)) {
        return res.status(400).json({
          message: "Valid classId is required",
        });
      }

      if (!admissionNo) {
        return res.status(400).json({
          message: "admissionNo is required",
        });
      }

      if (userId !== null && (!Number.isInteger(userId) || userId <= 0)) {
        return res.status(400).json({
          message: "Valid userId is required",
        });
      }

      // ✅ Check foreign keys BEFORE create (prevents Prisma crash)
      const existingClass = await prisma.class.findUnique({
        where: { id: classId },
      });

      if (!existingClass) {
        return res.status(400).json({
          message: "Class not found",
        });
      }

      if (req.user!.role === "TEACHER") {
        const assigned = await prisma.teacherSubject.findFirst({
          where: { teacherId: req.user!.id, classId, isActive: true },
          select: { id: true },
        });
        if (!assigned) {
          return res.status(403).json({ message: "Active teacher assignment required for this class" });
        }
      }

      if (userId !== null) {
        const existingUser = await prisma.user.findUnique({
          where: { id: userId },
          select: { role: true, student: { select: { id: true } } },
        });

        if (!existingUser || existingUser.role !== "STUDENT") {
          return res.status(400).json({
            message: "User must exist and have STUDENT role",
          });
        }
        if (existingUser.student) {
          return res.status(409).json({
            message: "User already linked to another student",
          });
        }
      }

      // ✅ Create student safely
      const student = await prisma.student.create({
        data: {
          firstName,
          lastName,
          classId,
          admissionNo,
          dob: dob ? new Date(dob) : null,
          userId,
        },
      });



      res.status(201).json(student);
    } catch (err: any) {





      res.status(500).json({
        message: "Student creation failed",
        error: err.message,
        meta: err.meta || null,
      });
    }
  }
);
// ✅ Get ALL students (EXCLUDES archived)
router.get(
  "/",
  authenticate,
  requireRole(["ADMIN", "TEACHER"]),
  async (req, res) => {
    try {
      const students = await prisma.student.findMany({
        where: {
          isArchived: false,
          ...(req.user!.role === "TEACHER"
            ? {
                class: {
                  teacherSubjects: {
                    some: { teacherId: req.user!.id, isActive: true },
                  },
                },
              }
            : {}),
        },
        orderBy: { id: "asc" },
        include: {
          class: true,
          user: {select: safeUserSelect},
          parentLinks: {
            include: {
              parent: true,
            },
          },
        },
      });

      res.json(students);
    } catch (err) {

      res.status(500).json({ message: "Server error" });
    }
  }
);

// ✅ Get ARCHIVED students
router.get(
  "/archived",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      const students = await prisma.student.findMany({
        where: {
          isArchived: true,
        },
        include: {
          class: true,
        },
      });

      res.json(students);
    } catch (err) {

      res.status(500).json({ error: "Failed to fetch archived students" });
    }
  }
);

// Get student (RBAC ownership check)
router.get(
  "/:id",
  authenticate,
  authorizeStudentAccess,
  async (req, res) => {
    try {
      const id = Number(req.params.id);

      if(req.user!.role === "STUDENT")return res.json(await studentOverview(prisma,req.user!.id));
      const student = await prisma.student.findUnique({
        where: { id },
        include: {
          class: true,
          user: {select: safeUserSelect},
          parentLinks: {
            include: {
              parent: true,
            },
          },
          guardians: { include: { user: {select: safeUserSelect} } },
          sponsorships: { include: { sponsor: true } },
          enrollments: { include: { subject: true } },

          invoices: true,
          discipline: true,
        },
      });

      if (!student) {
        return res.status(404).json({ message: "Student not found" });
      }

      res.json(student);
    } catch (err) {

      res.status(500).json({ message: "Server error" });
    }
  }
);
// ✅ DELETE → ARCHIVE
router.delete(
  "/:id",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      await prisma.student.update({
        where: { id: Number(req.params.id) },
        data: { isArchived: true },
      });

      res.json({ message: "Student archived" });
    } catch (err) {

      res.status(500).json({ error: "Failed to archive student" });
    }
  }
);

// ✅ RESTORE student
router.put(
  "/:id/restore",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    try {
      await prisma.student.update({
        where: { id: Number(req.params.id) },
        data: { isArchived: false },
      });

      res.json({ message: "Student restored" });
    } catch (err) {

      res.status(500).json({ error: "Restore failed" });
    }
  }
);

// 🔥 GET STUDENT DETAILS (TERM AWARE)
router.get(
  "/:id/details",
  authenticate,
  requireRole(["ADMIN", "TEACHER"]),
  authorizeStudentAccess,
  async (req, res) => {
    try {
      const studentId = Number(req.params.id);

      const termId = req.query.termId
        ? Number(req.query.termId)
        : null;

      if (Number.isNaN(studentId)) {
        return res.status(400).json({
          message: "Invalid student id",
        });
      }

      // ✅ ATTENDANCE (TERM AWARE)
      let attendanceSummary;
      if (termId) {
        const term = await prisma.term.findUnique({
          where: { id: termId },
          select: { id: true, classId: true, startDate: true, endDate: true },
        });
        if (!term) return res.status(404).json({ message: "Term not found" });
        const byStudent = await loadReportAttendance(prisma, {
          classId: term.classId,
          termId: term.id,
          startDate: term.startDate,
          endDate: term.endDate,
          studentIds: [studentId],
        });
        attendanceSummary = byStudent.get(studentId)!;
      } else {
        const attendance = await prisma.attendanceEntry.findMany({
          where: { studentId, session: { status: AttendanceSessionStatus.SUBMITTED } },
          select: { status: true, period: true, session: { select: { date: true } } },
        });
        attendanceSummary = summarizeAttendanceDays(attendance.map((entry) => ({
          period: entry.period,
          status: entry.status,
          date: entry.session.date,
        })));
      }
      const present = attendanceSummary.present;
      const absent = attendanceSummary.absent;

      // ✅ PARENT LOGS
      const logs = await prisma.parentContactLog.findMany({
        where: { studentId },

        orderBy: {
          createdAt: "desc",
        },
      });

      // ✅ DISCIPLINE (TERM AWARE)
      const discipline = await prisma.discipline.findMany({
        where: {
          studentId,

          ...(termId
            ? {
                termId,
              }
            : {}),
        },

        include: {
          term: true,
        },

        orderBy: {
          date: "desc",
        },
      });

      // ✅ HEALTH NOTES
      const student = await prisma.student.findUnique({
        where: {
          id: studentId,
        },

        select: {
          healthNotes: true,
        },
      });

      // ✅ RESPONSE
      res.json({
        present,
        absent,
        attendanceRate: "attendanceRate" in attendanceSummary
          ? attendanceSummary.attendanceRate
          : attendanceSummary.completedDays > 0
            ? Math.round(((attendanceSummary.completedDays - absent) / attendanceSummary.completedDays) * 100)
            : null,
        attendanceState: "state" in attendanceSummary ? attendanceSummary.state : undefined,
        attendanceDraftDays: "draftDays" in attendanceSummary ? attendanceSummary.draftDays : undefined,
        attendanceIncompleteDays: attendanceSummary.incomplete,
        logs,
        discipline,
        healthNotes: student?.healthNotes || "",
      });
    } catch (error) {


      res.status(500).json({
        message: "Failed to load student details",
      });
    }
  }
);

// ✅ UPDATE HEALTH NOTES (NEW ROUTE — RIGHT AFTER DETAILS)
router.put(
  "/:id/health",
  authenticate,
  requireRole(["ADMIN", "TEACHER"]),
  authorizeStudentAccess,
  updateHealth
);

// 🔥 ADD PARENT CONTACT LOG
router.post(
  "/:id/contact-log",
  authenticate,
  requireRole(["ADMIN", "TEACHER"]),
  authorizeStudentAccess,
  async (req, res) => {
    try {
      const studentId = Number(req.params.id);
      const { message } = req.body;

      if (Number.isNaN(studentId)) {
        return res.status(400).json({
          message: "Invalid student id",
        });
      }

      if (!message || message.trim() === "") {
        return res.status(400).json({
          message: "Message is required",
        });
      }

      const log = await prisma.parentContactLog.create({
        data: {
          studentId,
          message: message.trim(),
          createdAt: new Date(),
        },
      });

      res.status(201).json(log);
    } catch (error) {


      res.status(500).json({
        message: "Failed to create contact log",
      });
    }
  }
);

// 🔥 BULK CREATE STUDENTS FROM CSV
router.post(
  "/bulk",
  authenticate,
  requireRole(["ADMIN"]),
  async (req, res) => {
    const rows = req.body;

    if (!Array.isArray(rows)) {
      return res.status(400).json({
        message: "Invalid data format",
      });
    }

    let created = 0;
    let failed = 0;
    const errors: any[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];

      try {
        let {
          firstName,
          lastName,
          admissionNo,
          className,
          parentName,
        } = row;

        // ✅ NORMALIZE INPUT
        firstName = firstName?.trim();
        lastName = lastName?.trim();
        admissionNo = admissionNo?.trim();
        className = className?.trim();
        parentName = parentName?.trim();

        // ✅ VALIDATION (aligned with system rules)
        if (!firstName || !admissionNo || !className) {
          failed++;
          errors.push({
            row: i + 1,
            message: "Missing required fields (firstName, admissionNo, className)",
          });
          continue;
        }

        // 🔥 NORMALIZE CLASS NAME (THE FIX)
        const normalizedClassName = className
          ?.trim()
          .toUpperCase()
          .replace(/\s+/g, " ")
          .replace(/GRADE(\d+)/, "GRADE $1");

        // 🔍 FIND CLASS USING NORMALIZED VALUE
        let cls = await prisma.class.findFirst({
          where: {
            name: normalizedClassName,
          },
        });

        // ➕ AUTO-CREATE CLEAN CLASS NAME ONLY
        if (!cls) {
          cls = await prisma.class.create({
            data: {
              name: normalizedClassName,
            },
          });


        }

        // ✅ CHECK DUPLICATE ADMISSION NUMBER
        const existing = await prisma.student.findFirst({
          where: { admissionNo },
        });

        if (existing) {
          failed++;
          errors.push({
            row: i + 1,
            message: `Admission number already exists: ${admissionNo}`,
          });
          continue;
        }

        // ✅ OPTIONAL: FIND PARENT
        let parentId: string | null = null;

        if (parentName) {
          const parent = await prisma.parent.findFirst({
            where: {
              name: {
                equals: parentName,
                mode: "insensitive",
              },
            },
          });

          if (parent) {
            parentId = parent.id;
          }
        }

        // ✅ CREATE STUDENT WITH CORRECT RELATION
        const student = await prisma.student.create({
          data: {
            firstName,
            lastName: lastName || "",
            admissionNo,
            classId: cls.id, // 🔥 THIS IS THE FIX
          },
        });

        // ✅ LINK PARENT
        if (parentId) {
          await prisma.parentStudent.create({
            data: {
              studentId: student.id,
              parentId,
            },
          });
        }

        created++;
      } catch (err: any) {
        failed++;
        errors.push({
          row: i + 1,
          message: err.message || "Unknown error",
        });
      }
    }

    return res.json({
      created,
      failed,
      errors,
    });
  }
);

export default router;
