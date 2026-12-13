import {prisma} from "../prisma/client";
import {historicalStudentWhere} from "./historicalEnrollment.service";
import {calculatePointsPercentage} from "./assignmentPointsPercentage.service";
/** Legacy assessment publication bridge. Never rewrite an existing official grade,
 * closed term, approved override or historical snapshot when scores are retrieved. */
export async function computeGradesForSubject({classId,subjectId,termId}:{classId:number;subjectId:number;termId:number}){
 return prisma.$transaction(async tx=>{
  const term=await tx.term.findFirst({where:{id:termId,classId}});
  if(!term||term.isLocked||!term.isActive)throw Object.assign(new Error("Closed or missing academic term; historical grades are read-only"),{status:409});
  const assessments=await tx.assessment.findMany({where:{subjectId,classId,termId,status:"SUBMITTED"},select:{id:true,maxScore:true,scores:{select:{studentId:true,score:true}}}});
  if(!assessments.length)return;
  const students=await tx.student.findMany({where:historicalStudentWhere(classId,term),select:{id:true}});
  for(const student of students){
   const value=calculatePointsPercentage(student.id,assessments.map(a=>({maxPoints:a.maxScore,scores:a.scores})));
   if(value===null)continue;
   // Existing grades are already authoritative, including approved audit overrides.
   await tx.grade.createMany({data:[{studentId:student.id,subjectId,termId,total:value,average:value}],skipDuplicates:true});
  }
 });
}
