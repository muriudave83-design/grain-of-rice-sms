import { Request, Response } from "express";
import { AttendanceSessionStatus, Role } from "@prisma/client";
import { prisma } from "../prisma/client";
import { AttendanceSessionService } from "../services/attendance/attendanceSession.service";
import { countAbsentDays, dailyAttendanceResult, summarizeAttendanceDays } from "../services/attendance/attendanceDomain";

export class AttendanceController {
  static async submitSession(
    req: Request,
    res: Response
  ) {
    try {
      const sessionId = Number(req.params.id);
      const user = req.user;

      if (!user) {
        return res.status(401).json({
          message: "Not authenticated",
        });
      }

      // RBAC handled in middleware
      const teacherId = user.id;

      const session =
        await AttendanceSessionService.submitSession(
          sessionId,
          teacherId
        );

      return res.json(session);
    } catch (error: unknown) {
      (void ["submitSession error:",error], console.error("School operation event: attendance.controller.ts"));

      const err =
        error as {
          status?: number;
          message?: string;
        };

      return res.status(err.status || 500).json({
        message: err.message || "Server error",
      });
    }
  }
}

/**
 * ============================================================
 * ATTENDANCE REPORT (ADMIN / INSPECTION)
 * ============================================================
 */
export const getAttendanceReport = async (
  req: Request,
  res: Response
) => {
  try {
    const { classId, startDate, endDate } =
      req.query;

    if (
      !classId ||
      !startDate ||
      !endDate
    ) {
      return res.status(400).json({
        message:
          "classId, startDate and endDate are required",
      });
    }

    const requestedClassId = Number(classId);
    const start = new Date(startDate as string);
    start.setHours(0, 0, 0, 0);

    const end = new Date(endDate as string);
    end.setHours(23, 59, 59, 999);

    if (!Number.isInteger(requestedClassId) || Number.isNaN(start.getTime()) ||
      Number.isNaN(end.getTime()) || start > end) {
      return res.status(400).json({ message: "Invalid class or date range" });
    }

    let historicalTeacherOnly=false;
    if (req.user?.role === Role.TEACHER) {
      const assignment = await prisma.teacherSubject.findFirst({
        where: { teacherId: req.user.id, classId: requestedClassId, isActive: true, class: { isArchived: false } },
        select: { id: true },
      });
      if (!assignment) historicalTeacherOnly=true;
    }

    const schoolClass = await prisma.class.findFirst({
      where: { id: requestedClassId, isArchived: false },
      select: { id: true },
    });
    if (!schoolClass) return res.status(404).json({ message: "Active class not found" });

    const sessions =
      await prisma.attendanceSession.findMany({
        where: {
          classId: requestedClassId,
          ...(historicalTeacherOnly?{teacherId:req.user!.id}:{}),
          date: {
            gte: start,
            lte: end,
          },
        },
        select: {
          id: true,
          date: true,
          status: true,
        },
        orderBy: { id: "desc" },
      });

    if (sessions.length === 0) {
      return res.json({
        records: [],
        summary: {
          totalStudents: 0,
          totalStudentDays: 0,
          present: 0,
          absent: 0,
          late: 0,
          excused: 0,
          incomplete: 0,
          draftDays: 0,
        },
      });
    }

    const latestSessionByDate = new Map<string, (typeof sessions)[number]>();
    for (const session of sessions) {
      const dateKey = session.date.toISOString().slice(0, 10);
      const current = latestSessionByDate.get(dateKey);
      if (!current ||
        (session.status === AttendanceSessionStatus.SUBMITTED && current.status !== AttendanceSessionStatus.SUBMITTED) ||
        (session.status === current.status && session.id > current.id)) {
        latestSessionByDate.set(dateKey, session);
      }
    }
    const selectedSessions = [...latestSessionByDate.values()];
    const sessionIds = selectedSessions
      .filter((session) => session.status === AttendanceSessionStatus.SUBMITTED)
      .map((session) => session.id);
    const draftDays = selectedSessions.filter(
      (session) => session.status === AttendanceSessionStatus.DRAFT,
    ).length;

        const allRecords =
          await prisma.attendanceEntry.findMany({
            where: {
              attendanceSessionId: {
                in: sessionIds,
              },

            },
            include: {
              student: true,
              session: true,
            },
            orderBy: {
              id: "desc",
            },
          });

        const dailyMap = new Map<string, typeof allRecords>();

        for (const record of allRecords) {
          const sessionDate = new Date(record.session.date)
            .toISOString()
            .split("T")[0];

          const key = `${record.studentId}-${sessionDate}`;

          dailyMap.set(key, [...(dailyMap.get(key) ?? []), record]);
        }

        const report = [...dailyMap.values()].map((records) => {
          const record = records[0];
          const daily = summarizeAttendanceDays(records.map((entry) => ({
            period: entry.period,
            status: entry.status,
            date: entry.session.date,
          })));
          const status = dailyAttendanceResult(records.map((entry) => ({
            period: entry.period,
            status: entry.status,
            date: entry.session.date,
          })));
          return {
        studentId: record.student.id,
        studentName: `${record.student.firstName} ${record.student.lastName}`,
        admissionNumber:
          record.student.admissionNo || "N/A",
        legacyStatus: records.find((entry) => entry.period === "LEGACY")?.status ?? null,
        morningStatus: records.find((entry) => entry.period === "MORNING")?.status ?? null,
        afternoonStatus: records.find((entry) => entry.period === "AFTERNOON")?.status ?? null,
        status,
        absentForDay: daily.absent === 1,
        date: record.session.date,
      }});

      const summary = {
        totalStudents: new Set(report.map((record) => record.studentId)).size,
        totalStudentDays: report.length,
        present: report.filter((record) => record.status === "PRESENT").length,
        absent: report.filter((record) => record.status === "ABSENT").length,
        late: report.filter((record) => record.status === "LATE").length,
        excused: report.filter((record) => record.status === "EXCUSED").length,
        incomplete: report.filter((record) => record.status === "INCOMPLETE").length,
          draftDays,
      };

    return res.json({
      records: report,
      summary,
    });
  } catch (error: unknown) {
    (void ["REPORT ERROR:",error], console.error("School operation event: attendance.controller.ts"));

    const err =
      error as {
        message?: string;
      };

    return res.status(500).json({
      message: "Server error",
      error: err.message || "Unknown error",
    });
  }
};

/**
 * ============================================================
 * STUDENT — ATTENDANCE SUMMARY
 * ============================================================
 */
export const getStudentAttendanceSummary =
  async (
    req: Request,
    res: Response
  ) => {
    try {
      const user = req.user;

      if (!user) {
        return res.status(401).json({
          message: "Not authenticated",
        });
      }

      const student =
        await prisma.student.findFirst({
          where: {
            userId: user.id,
          },
        });

      if (!student) {
        return res.status(404).json({
          message: "Student not found",
        });
      }

      const records =
        await prisma.attendanceEntry.findMany({
          where: {
            studentId: student.id,
          },
          include: { session: true },
        });

      const finalizedRecords = records.filter(
        (entry) => entry.session.status === AttendanceSessionStatus.SUBMITTED,
      );
      const daily = summarizeAttendanceDays(finalizedRecords.map((entry) => ({
        period: entry.period,
        status: entry.status,
        date: entry.session.date,
      })));
      const { totalDays, present, absent } = daily;
      const draftDays = new Set(records
        .filter((entry) => entry.session.status === AttendanceSessionStatus.DRAFT)
        .map((entry) => entry.session.date.toISOString().slice(0, 10))).size;

      const percentage =
        daily.completedDays === 0
          ? null
          : Math.round(
              ((daily.completedDays - absent) / daily.completedDays) * 100
            );

      return res.json({
        totalDays,
        present,
        absent,
        percentage,
        draftDays,
        incompleteDays: daily.incomplete,
        state: daily.completedDays > 0
          ? daily.incomplete > 0 ? "PARTIALLY_FINALIZED" : "FINALIZED"
          : draftDays > 0 ? "DRAFT_ONLY" : totalDays > 0 ? "FINALIZED_INCOMPLETE" : "NO_DATA",
      });
    } catch (error: unknown) {
      (void ["getStudentAttendanceSummary error:",error], console.error("School operation event: attendance.controller.ts"));

      return res.status(500).json({
        message:
          "Failed to fetch attendance summary",
      });
    }
  };

/**
 * ============================================================
 * PARENT — GET ATTENDANCE
 * ============================================================
 */
export const getParentAttendance = async (
  req: Request,
  res: Response
) => {
  try {
    const user = req.user;

    if (!user) {
      return res.status(401).json({
        message: "Not authenticated",
      });
    }

    // Resolve Parent profile from authenticated User
    const parent = await prisma.parent.findUnique({
      where: {
        userId: user.id,
      },
    });

    if (!parent) {
      return res.status(404).json({
        message: "Parent profile not found",
      });
    }

    const links =
      await prisma.parentStudent.findMany({
        where: {
          parentId: parent.id,
        },
        select: {
          studentId: true,
        },
      });

    const studentIds = links.map(
      (link) => link.studentId
    );

    if (studentIds.length === 0) {
      return res.json([]);
    }

    const entries =
      await prisma.attendanceEntry.findMany({
        where: {
          studentId: {
            in: studentIds,
          },
        },
        include: {
          session: {
            include: {
              class: true,
            },
          },
          student: true,
        },
        orderBy: {
          id: "desc",
        },
      });

    return res.json(entries);
  } catch (error: unknown) {
    (void ["getParentAttendance error:",error], console.error("School operation event: attendance.controller.ts"));

    return res.status(500).json({
      message:
        "Failed to fetch attendance",
    });
  }
};

/**
 * ============================================================
 * ADMIN — ABSENCE COUNT
 * ============================================================
 */
export const getStudentAbsenceCount = async (
  req: Request,
  res: Response
) => {
  try {
    const { studentId, startDate, endDate } =
      req.query;

    if (
      !studentId ||
      !startDate ||
      !endDate
    ) {
      return res.status(400).json({
        message:
          "studentId, startDate and endDate are required",
      });
    }

    const start = new Date(startDate as string);
    start.setHours(0, 0, 0, 0);

    const end = new Date(endDate as string);
    end.setHours(23, 59, 59, 999);

    const absenceEntries =
      await prisma.attendanceEntry.findMany({
        where: {
          studentId: Number(studentId),
          session: {
            // An unsubmitted register is not evidence of an absence.
            status: AttendanceSessionStatus.SUBMITTED,
            date: {
              gte: start,
              lte: end,
            },
          },
        },
        include: { session: true },
      });
    const absentCount = countAbsentDays(absenceEntries.map((entry) => ({
      period: entry.period,
      status: entry.status,
      date: entry.session.date,
    })));

    return res.json({
      studentId: Number(studentId),
      totalAbsent: absentCount,
    });
  } catch (error: unknown) {
    (void ["ABSENCE COUNT ERROR:",error], console.error("School operation event: attendance.controller.ts"));

    const err =
      error as {
        message?: string;
      };

    return res.status(500).json({
      message: "Server error",
      error: err.message || "Unknown error",
    });
  }
};
