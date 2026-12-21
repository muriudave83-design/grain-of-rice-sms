import academicRolloverRoutes from "./routes/academicRollover.routes";
import {studentPortalRoutes,accountAdminRoutes} from "./routes/studentPortal.routes";
import studentAccountsRoutes from "./routes/studentAccounts.routes";
import resultPublicationRoutes from "./routes/resultPublication.routes";
import {jwtSecret} from "./utils/jwtConfiguration";
import dotenv from "dotenv";
dotenv.config();


import express from "express";
import type { Request, Response } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { explainFinishedYear } from "./services/finishedYear.service";
import { prisma } from "./prisma/client";

import authRoutes from "./routes/authRoutes";
import protectedRoutes from "./routes/protectedRoutes";
import studentRoutes from "./routes/studentRoutes";
import { assessmentRoutes } from "./routes/assessmentRoutes";
import gradebookRoutes from "./routes/gradebookRoutes";
import dashboardRoutes from "./routes/dashboardRoutes";

import assignmentCategoryRoutes from "./routes/assignmentCategory.routes";
import termRoutes from "./routes/termRoutes";

import adminAuditLogRoutes from "./routes/admin.auditLogs.routes";
import adminUsersRoutes from "./routes/admin.users.routes";
import adminClassesRoutes from "./routes/admin/admin.classes.routes";
import adminSubjectsRoutes from "./routes/admin/admin.subjects.routes";
import adminStudentsRoutes from "./routes/admin/admin.students.routes";
import adminClassStudentsRoutes from "./routes/admin/admin.class.students.routes";
import adminClassSubjectsRoutes from "./routes/admin/admin.classSubjects.routes";
import adminGradebookRoutes from "./routes/admin/admin.gradebook.routes";
import schoolGradebookViewerRoutes from "./routes/schoolGradebookViewer.routes";
import adminAttendanceRoutes from "./routes/adminAttendance.routes";
import adminReportsRoutes from "./routes/admin/admin.reports.routes";

import parentRoutes from "./routes/parentRoutes";
import teacherSubjectsRoutes from "./routes/admin/admin.teacherSubjects.routes";
import teacherAssignmentsRoutes from "./routes/teacherAssignments.routes";

import { reportCardReadRoutes } from "./routes/reportCardReadRoutes";
import reportsRoutes from "./routes/reports.routes";

import { parentStudentRoutes } from "./routes/parentStudentRoutes";
import adminParentRoutes from "./routes/admin.parents.routes";

import reportCardPdfRoutes from "./routes/reportCardPdf.routes";
import attendanceRoutes from "./routes/attendanceRoutes";

import classesRoutes from "./routes/classes";
import teacherRoutes from "./routes/teacher.routes";

import feesRoutes from "./routes/fees.routes";
import sponsorshipRoutes from "./routes/sponsorship.routes";
import disciplineRoutes from "./routes/discipline.routes";
import combinedTeachingGroupRoutes from "./routes/combinedTeachingGroup.routes";

const app = express();

// ----------------------------------
// ✅ CORS (FIXED FOR RENDER)
// ----------------------------------
const corsOptions = {
  origin: [
    "http://localhost:5173",
    "http://localhost:5174",
    "http://localhost:3000",
    "https://sms-frontend-gjfo.onrender.com",
  ],
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  credentials: true,
};

app.use(cors(corsOptions));

// ✅ CRITICAL: handle preflight requests
app.options("*", cors(corsOptions));

// ----------------------------------
// MIDDLEWARE
// ----------------------------------
jwtSecret();
app.use(express.json({limit:"128kb"}));
app.use(cookieParser());
app.use(explainFinishedYear);
app.use(["/api/auth","/api/admin","/api/student-portal"],(_req,res,next)=>{res.setHeader("Cache-Control","no-store");next();});

app.use((req, res, next) => {
  try {
    const cookie = req.headers["cookie"];
    if (cookie && typeof cookie !== "string") {
      delete req.headers["cookie"];
    }
    next();
  } catch {
    next();
  }
});

// ----------------------------------
// HEALTH CHECK
// ----------------------------------
app.get("/api", (_req: Request, res: Response) => {
  res.json({ message: "Grain of Rice SMS backend is running 🚀" });
});

// ----------------------------------
// CORE ROUTES
// ----------------------------------
app.use("/api/auth", authRoutes);
app.use("/api/admin/academic-rollover", academicRolloverRoutes);
app.use("/api/student-portal",studentPortalRoutes);
app.use("/api/admin/student-accounts",studentAccountsRoutes);
app.use("/api/admin/result-publication",resultPublicationRoutes);
app.use("/api/admin",accountAdminRoutes);
app.use("/api/students", studentRoutes);
app.use("/api", protectedRoutes);
app.use("/api/assessments", assessmentRoutes);
app.use("/api/classes", classesRoutes);
app.use("/api/teacher", teacherRoutes);
app.use("/api/gradebook", gradebookRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/assignment-categories", assignmentCategoryRoutes);
app.use("/api/admin/attendance", adminAttendanceRoutes);
app.use("/api/terms", termRoutes);
app.use("/api/attendance", attendanceRoutes);

app.use("/api/fees", feesRoutes);
app.use("/api/sponsorship", sponsorshipRoutes);
app.use("/api/teacher-assignments", teacherAssignmentsRoutes);
app.use("/api/discipline", disciplineRoutes);
app.use("/api", combinedTeachingGroupRoutes);

// ----------------------------------
// REPORT CARDS
// ----------------------------------
app.use("/api/report-cards", reportCardReadRoutes);
app.use("/api", reportCardPdfRoutes);
app.use("/api/reports", reportsRoutes);

// ----------------------------------
// PARENT ↔ STUDENT
// ----------------------------------
app.use("/api/parent-students", parentStudentRoutes);

// ----------------------------------
// ADMIN ROUTES
// ----------------------------------
app.use("/api/admin", adminAuditLogRoutes);
app.use("/api/admin", adminUsersRoutes);
app.use("/api/admin", adminStudentsRoutes);
app.use("/api/admin", adminClassesRoutes);
app.use("/api/admin", adminSubjectsRoutes);
app.use("/api/admin", adminClassStudentsRoutes);
app.use("/api/admin", adminClassSubjectsRoutes);
app.use("/api/admin", adminGradebookRoutes);
app.use("/api/admin", adminReportsRoutes);
app.use("/api/gradebook-viewer", schoolGradebookViewerRoutes);
app.use("/api/admin", adminParentRoutes);
app.use("/api/admin", teacherSubjectsRoutes);

// ----------------------------------
// FALLBACK
// ----------------------------------
app.get("/", (_req: Request, res: Response) => {
  res.send("Backend API is running ✅");
});

// ----------------------------------
// SERVER
// ----------------------------------
if (require.main === module) {
  const PORT = Number(process.env.PORT) || 5055;
  app.listen(PORT, "0.0.0.0", () => {

  });
}

export { app };
