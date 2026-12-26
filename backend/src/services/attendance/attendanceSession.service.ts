import {
  AttendanceSessionStatus,
} from "@prisma/client";
import { prisma } from "../../prisma/client";
import { createAuditLog } from "../auditLog.service";
import { AuditAction } from "@prisma/client";
import { resolveAttendanceTermId, schoolDayRange } from "./reportAttendance.service";
import { registerYear } from "../yearEnrollment.service";


/* ------------------------------------------------------------------ */
/* TEMP stub — Phase 9 Notifications not implemented yet               */
/* Notifications must never block domain logic                         */
/* ------------------------------------------------------------------ */
const NotificationService = {
  emitEvent: (..._args: any[]) => {},
};

export class AttendanceSessionService {
  // =========================
  // CREATE SESSION
  // =========================
  static async createSession({
    classId,
    teacherId,
    date,
  }: {
    classId: number;
    teacherId: number;
    date: Date;
  }) {
    try {
      return await prisma.$transaction(async (tx) => {
        const classExists = await tx.class.findUnique({
          where: { id: classId },
        });

        if (!classExists) {
          throw { status: 404, message: "Class not found" };
        }

        const activeAssignment = await tx.teacherSubject.findFirst({
          where: { teacherId, classId, isActive: true, class: { isArchived: false } },
          select: { id: true },
        });
        if (!activeAssignment) throw { status: 403, message: "Active teacher assignment required" };

        /* ---------------------------------------------------- */
        /* Prevent duplicate attendance sessions                 */
        /* ---------------------------------------------------- */
        const { start: today, endExclusive: tomorrow } = schoolDayRange(date);

        const existing = await tx.attendanceSession.findFirst({
          where: {
            classId,
            date: {
              gte: today,
              lt: tomorrow,
            },
          },
        });

        if (existing) {
          throw {
            status: 409,
            message:
              "Attendance for today already exists. You can view or continue the session until tomorrow.",
          };
        }

        await registerYear(tx, classId, date); // refuses a term that is not open
        const termId = await resolveAttendanceTermId(tx, classId, date);
        return await tx.attendanceSession.create({
          data: {
            classId,
            teacherId,
            date,
            termId,
            status: AttendanceSessionStatus.DRAFT,
          },
        });
      });
    } catch (error: any) {
      if (error.code === "P2002") {
        throw {
          status: 409,
          message:
            "Attendance for today already exists. You can view or continue the session until tomorrow.",
        };
      }

      throw error;
    }
  }

  // =========================
  // SUBMIT SESSION
  // =========================
  /** A teacher submits only their own register. The office submits any register, whoever marked it. */
  static async submitSession(sessionId: number, actorId: number, actorRole: string = "TEACHER") {
    const office = actorRole === "ADMIN" || actorRole === "ATTENDANCE_OFFICER";
    const updated = await prisma.$transaction(async (tx) => {
      const session = await tx.attendanceSession.findUnique({
        where: { id: sessionId },
        include: {
          class: true,
          entries: true,
        },
      });

      if (!session) {
        throw { status: 404, message: "Attendance session not found" };
      }

      if (!office) {
        if (session.teacherId !== actorId) {
          throw { status: 403, message: "Unauthorized" };
        }

        const activeAssignment = await tx.teacherSubject.findFirst({
          where: { teacherId: actorId, classId: session.classId, isActive: true, class: { isArchived: false } },
          select: { id: true },
        });
        if (!activeAssignment) throw { status: 403, message: "Active teacher assignment required" };
      }

      if (session.status === AttendanceSessionStatus.SUBMITTED) {
        throw { status: 409, message: "Attendance already submitted" };
      }
      await registerYear(tx, session.classId, session.date, session.termId); // refuses a closed term

      const closed = await tx.attendanceSession.updateMany({
        where: { id: sessionId, status: AttendanceSessionStatus.DRAFT },
        data: { status: AttendanceSessionStatus.SUBMITTED },
      });
      if (closed.count !== 1) throw { status: 409, message: "Attendance already submitted" };
      return tx.attendanceSession.findUniqueOrThrow({ where: { id: sessionId } });
    });
    // Written after the register is released: it uses its own connection, and saves may be waiting on this one.
    await createAuditLog({
      action: AuditAction.ATTENDANCE_SUBMITTED,
      entityType: "AttendanceSession",
      entityId: String(updated.id),
      actorUserId: String(actorId),
      actorRole,
      metadata: {
        classId: updated.classId,
        date: updated.date,
      },
    });

    try {
      NotificationService.emitEvent({
        name: "attendance.submit",
        occurredAt: new Date(),
        actor: { userId: actorId, role: actorRole },
        entity: { type: "AttendanceSession", id: updated.id },
        metadata: {
          classId: updated.classId,
          date: updated.date,
        },
      });
    } catch {}

    return updated;
  }

  // =========================
  // GET BY CLASS
  // =========================
  static async getByClass({
    classId,
    requester,
  }: {
    classId: number;
    requester: { role: string; teacherId?: number };
  }) {
    let permitted:any={classId};
    if(requester.role==="TEACHER"){
      const owns=await prisma.teacherSubject.findFirst({where:{classId,teacherId:requester.teacherId,isActive:true},select:{id:true}});
      if(!owns){const grants=await prisma.academicTeachingAssignment.findMany({where:{classId,teacherId:requester.teacherId},select:{termId:true}});permitted={classId,OR:[{teacherId:requester.teacherId},{termId:{in:grants.map(g=>g.termId)}}]};}
    }
    return prisma.attendanceSession.findMany({where:permitted,include:{entries:true},orderBy:{date:"desc"}});
  }
}
