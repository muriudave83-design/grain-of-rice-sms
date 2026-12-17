import {historicalScope,historicalTeacherAllowed} from "../services/historicalEnrollment.service";
import { notPrepared } from "../services/yearEnrollment.service";
import {publishedCards} from "../services/studentPortal.service";
import {presentOfficialReportCardSnapshot} from "../services/reportCardSnapshotPresentation.service";
import { Request, Response } from "express";
import { prisma } from "../prisma/client";
import {
  hasRequiredPrecondition,
  isTransientCommentSaveError,
  saveAuthorizedReportComment,
  SavePreconditionError,
} from "../services/optimisticSave.service";
import { loadAuthoritativeReportResults, summarizeCompleteReport } from "../services/authoritativeReport.service";
import { loadReportAttendance } from "../services/attendance/reportAttendance.service";

export const saveReportComment = async (req: Request, res: Response) => {
  try {
    const { studentId, teacherSubjectId, termId, comment, expectedUpdatedAt, allowEmpty } = req.body;
    if (!studentId || !teacherSubjectId || !termId) return res.status(400).json({ message: "Missing fields" });
    if (!hasRequiredPrecondition(req.body, "expectedUpdatedAt")) {
      return res.status(428).json({ message: "expectedUpdatedAt precondition is required" });
    }
    const saved = await saveAuthorizedReportComment(prisma, {
        teacherId: (req as any).user.id,
        studentId: Number(studentId),
        teacherSubjectId: Number(teacherSubjectId),
        termId: Number(termId),
        comment: String(comment ?? ""),
        expectedUpdatedAt: expectedUpdatedAt === null ? null : String(expectedUpdatedAt),
        allowEmpty: allowEmpty === true,
    });
    return res.json(saved);
  } catch (err) {
    if (err instanceof SavePreconditionError) {
      return res.status(err.status).json({ message: err.message, current: err.current });
    }
    if (isTransientCommentSaveError(err)) return res.status(503).json({ message: "Comment save temporarily unavailable; your draft is safe. Retry shortly.", retryable: true });
    (void ["Save comment error:",err], console.error("School operation event: reports.controller.ts"));
    return res.status(500).json({ message: "Something went wrong" });
  }
};

export const getStudentReport = async (req: Request, res: Response) => {
  const studentId = Number(req.params.studentId);
  if (!Number.isInteger(studentId) || studentId <= 0) return res.status(400).json({ message: "Invalid studentId" });

  try {
    const student = await prisma.student.findUnique({ where: { id: studentId }, include: { class: true } });
    if (!student) return res.status(404).json({ message: "Student not found" });
    const requestedTerm=Number(req.query.termId);
    const historicalTerm=requestedTerm?await prisma.term.findUnique({where:{id:requestedTerm},include:{class:true}}):null;
    if(requestedTerm&&!historicalTerm)return res.status(404).json({message:"Term not found"});
    if(historicalTerm&&!await prisma.student.findFirst({where:{id:student.id,...await historicalScope(prisma,historicalTerm.classId,historicalTerm.id)},select:{id:true}}))return res.status(404).json({message:"No evidenced enrollment or records for this term"});
    const classId=historicalTerm?.classId??student.classId;
    const user = (req as any).user;

    if (user.role === "STUDENT" && student.userId !== user.id) return res.status(403).json({ message: "Not allowed to view this student" });
    if (user.role === "TEACHER") {
      const assigned = await prisma.teacherSubject.findFirst({
        where: { teacherId: user.id, classId:classId??-1, isActive: true },
        select: { id: true },
      });
      if (!assigned && !(historicalTerm&&await historicalTeacherAllowed(prisma,user.id,historicalTerm.classId,historicalTerm.id))) return res.status(403).json({ message: "Not assigned to this class" });
    }
    if (user.role === "PARENT") {
      const linked = await prisma.parentStudent.findFirst({
        where: { studentId: student.id, parent: { userId: user.id } },
        select: { id: true },
      });
      if (!linked) return res.status(403).json({ message: "Not linked to this student" });
    }

    if(user.role === "STUDENT" || user.role === "PARENT") {
      const cards=await publishedCards(prisma,student.id,Number(req.query.termId)||undefined);
      if(!cards.length)return res.status(404).json({message:"No published report card is available"});
      return res.json(await presentOfficialReportCardSnapshot(prisma,cards[0]));
    }
    if(!classId)return res.status(409).json({message:"Select an evidenced historical term for this former student"});
    const terms = await prisma.term.findMany({
      where: { ...notPrepared, OR:[{classId},{reportCards:{some:{studentId:student.id}}},{grades:{some:{studentId:student.id}}},...(await prisma.studentClassEnrollment.findMany({where:{studentId:student.id,academicYear:{not:null},classId:{not:null}},select:{academicYear:true,classId:true}})).map(e=>({academicYear:e.academicYear!,classId:e.classId!}))] },
      orderBy: [{ academicYear: "desc" }, { startDate: "desc" }, { id: "desc" }],
      select: { id: true, name: true, academicYear: true, startDate: true, endDate: true, isLocked: true },
    });
    const termIdRaw = req.query.termId;
    const termId = typeof termIdRaw === "string" ? Number(termIdRaw) : null;
    const identity = {
      studentId: student.id,
      student: `${student.firstName} ${student.lastName}`.replace(/\s+/g, " ").trim(),
      class: historicalTerm?.class.name??student.class?.name??"Historical record",
      terms,
    };

    if (termId === null) {
      return res.json({
        ...identity,
        selectedTermId: null,
        subjects: [],
        summary: { total: null, average: null, grade: null, gradeDescription: null, isComplete: false },
      });
    }
    if (!Number.isInteger(termId) || !terms.some((term) => term.id === termId)) {
      return res.status(400).json({ message: "Select an evidenced historical term" });
    }

    const selectedTerm = terms.find((term) => term.id === termId)!;
    const [{ resultsByStudent }, attendanceByStudent] = await Promise.all([
      loadAuthoritativeReportResults(prisma, {
        classId,
        termId,
        studentIds: [student.id],
        requestingTeacherId: user.role === "TEACHER" ? user.id : undefined,
        includeComments: true,
      }),
      loadReportAttendance(prisma, {
        classId,
        termId,
        startDate: selectedTerm.startDate,
        endDate: selectedTerm.endDate,
        studentIds: [student.id],
      }),
    ]);
    const subjects = (resultsByStudent.get(student.id) ?? []).map((subject) => ({
      ...subject,
      subject: subject.subjectName,
      average: subject.finalGrade,
    }));

    return res.json({
      ...identity,
      selectedTermId: termId,
      subjects,
      summary: summarizeCompleteReport(subjects),
      attendance: attendanceByStudent.get(student.id),
    });
  } catch (err) {
    (void ["getStudentReport error:",err], console.error("School operation event: reports.controller.ts"));
    return res.status(500).json({ message: "Error generating report" });
  }
};
