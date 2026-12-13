import {historicalScope,historicalTeacherAllowed} from "../services/historicalEnrollment.service";
import {loadClassReports} from "../services/classReport.service";
// backend/src/controllers/gradebookController.ts
import { Request, Response } from "express";
import { prisma } from "../prisma/client";
import {
  computeFinalForStudent,
  computeFinalForStudentsBulk,
} from "../utils/gradeHelpers";


/**
 * Teacher gradebook (NEVER FAIL VERSION)
 */
export const getTeacherGradebook=async(req:Request,res:Response)=>{
 try{const termId=Number(req.query.termId),subjectId=Number(req.params.subjectId);if(!termId)return res.status(400).json({message:"Select an academic term; results from different years cannot be combined"});
 const term=await prisma.term.findUnique({where:{id:termId}});if(!term)return res.status(404).json({message:"Term not found"});
 if(!await historicalTeacherAllowed(prisma,req.user!.id,term.classId,termId,subjectId))return res.status(403).json({message:"Not authorized for this historical class/subject"});
 const rows=await loadClassReports(prisma,{classId:term.classId,termId,termStartDate:term.startDate,termEndDate:term.endDate,requestingTeacherId:req.user!.id});
 return res.json({subject:await prisma.subject.findUnique({where:{id:subjectId},select:{id:true,name:true}}),students:rows.map((s:any)=>({...s,finalScore:s.subjects.find((x:any)=>x.subjectId===subjectId)?.finalGrade??null,details:s.subjects.filter((x:any)=>x.subjectId===subjectId)}))});
 }catch{return res.status(503).json({message:"Historical gradebook could not be loaded. Try again."});}
};

/**
 * Parent view (SAFE)
 */
export const getParentGradebook = async (req: Request,res: Response)=>{
 try{
  const studentId=Number(req.params.studentId);
  const allowed=await prisma.parentStudent.findFirst({where:{studentId,parent:{userId:req.user!.id}}});
  const guardian=allowed||await prisma.guardian.findFirst({where:{studentId,userId:req.user!.id}});
  if(!guardian)return res.status(403).json({message:"Not authorized for this student"});
  const cards=await prisma.reportCard.findMany({where:{studentId,status:"PUBLISHED",...(Number(req.query.termId)?{termId:Number(req.query.termId)}:{})},select:{termId:true,subjects:{select:{subjectId:true,total:true,subject:{select:{name:true}}}}},orderBy:{generatedAt:"desc"},take:1});
  return res.json({studentId,subjects:cards[0]?.subjects.map(s=>({subjectId:s.subjectId,subjectName:s.subject.name,finalScore:s.total,assessmentCount:null,details:[],status:"PUBLISHED"}))??[],message:cards.length?undefined:"No published results available"});
 }catch{return res.status(503).json({message:"Published gradebook is temporarily unavailable"});}
};

export const getAdminOverview=async(req:Request,res:Response)=>{
 try{const termId=Number(req.query.termId);if(!termId)return res.status(400).json({message:"Choose an academic term; years are never combined"});const term=await prisma.term.findUnique({where:{id:termId}});if(!term)return res.status(404).json({message:"Term not found"});return res.json({termId,classId:term.classId,overview:await loadClassReports(prisma,{classId:term.classId,termId,termStartDate:term.startDate,termEndDate:term.endDate})});}catch{return res.status(503).json({message:"Historical overview could not be loaded"});}
};
