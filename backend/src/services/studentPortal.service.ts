import {loadAuthoritativeReportResults} from "./authoritativeReport.service";
import {presentOfficialReportCardSnapshot} from "./reportCardSnapshotPresentation.service";
import {getLetterGrade} from "../utils/gradeDescriptions";
import {accessError} from "./accountAccess.service";
export const cardSelect={id:true,studentId:true,termId:true,classId:true,total:true,average:true,status:true,publishedAt:true,generatedAt:true,term:{select:{id:true,name:true,academicYear:true,startDate:true}},class:{select:{id:true,name:true}},subjects:{select:{subjectId:true,total:true,average:true,subject:{select:{id:true,name:true}}}}} as const;
export async function studentForUser(client:any,userId:number){
 const s=await client.student.findFirst({where:{userId,isArchived:false},select:{id:true,firstName:true,lastName:true,admissionNo:true,class:{select:{id:true,name:true}}}});
 if(!s)throw accessError("Student account is not linked. Ask the school administrator.",404);return s;
}
export async function publishedCards(client:any,studentId:number,termId?:number){
 return client.reportCard.findMany({where:{studentId,status:"PUBLISHED",...(termId?{termId}:{})},select:cardSelect,orderBy:[{term:{startDate:"desc"}},{id:"desc"}]});
}
export async function studentOverview(client:any,userId:number){
 const student=await studentForUser(client,userId);
 const [cards,releases]=await Promise.all([publishedCards(client,student.id),client.studentGradeRelease.findMany({where:{studentId:student.id,revokedAt:null},select:{termId:true,payload:true}})]);
 const ids=[...new Set([...cards.map((c:any)=>c.termId),...releases.map((x:any)=>x.termId)])];
 const terms=await client.term.findMany({where:{OR:[{id:{in:ids}},...(student.class?[{classId:student.class.id}]:[])]},select:{id:true,name:true,academicYear:true,class:{select:{id:true,name:true}}},orderBy:[{startDate:"desc"},{id:"desc"}]});
 const subjects=student.class?await client.classSubject.findMany({where:{classId:student.class.id,subject:{isArchived:false}},select:{subject:{select:{id:true,name:true}}},orderBy:{subject:{name:"asc"}}}):[];
 const latestReleasedTerm=terms.find((t:any)=>releases.some((x:any)=>x.termId===t.id));
 return {subjects:subjects.map((x:any)=>x.subject),latestReleasedTerm,latestReleasedSubjects:latestReleasedTerm?releases.filter((x:any)=>x.termId===latestReleasedTerm.id).map((x:any)=>x.payload):[],studentId:student.id,name:`${student.firstName} ${student.lastName}`,admissionNo:student.admissionNo,class:student.class,terms,reportCards:cards.map((c:any)=>({id:c.id,termId:c.termId,termName:c.term.name,academicYear:c.term.academicYear,className:c.class.name,status:c.status,publishedAt:c.publishedAt}))};
}
export async function studentGrades(client:any,userId:number,termId:number){
 const student=await studentForUser(client,userId);
 if(!Number.isSafeInteger(termId)||termId<=0)throw accessError("Choose an academic term");
 const releases=await client.studentGradeRelease.findMany({where:{studentId:student.id,termId,revokedAt:null},orderBy:{subjectId:"asc"},select:{payload:true,createdAt:true}});
 return {termId,subjects:releases.map((x:any)=>({...x.payload,releasedAt:x.createdAt})),message:releases.length?null:"No subject results have been released for this term."};
}
export async function studentCard(client:any,userId:number,termId:number){
 const student=await studentForUser(client,userId);const cards=await publishedCards(client,student.id,termId);
 if(!cards.length)throw accessError("Published report card not available",404);
 return presentOfficialReportCardSnapshot(client,cards[0]);
}
export async function releaseSubject(client:any,actor:{id:number;role:string},input:{termId:number;subjectId:number;confirmation?:string}){
 if(!Number.isSafeInteger(input.termId)||!Number.isSafeInteger(input.subjectId)||input.confirmation!=="RELEASE RESULTS")throw accessError("Choose a subject and term, then confirm RELEASE RESULTS");
 return client.$transaction(async(tx:any)=>{
  const authority=await tx.user.findFirst({where:{id:actor.id,isActive:true,isArchived:false},select:{role:true}});
  if(!authority||authority.role!==actor.role)throw accessError("Authorization changed. Sign in again.",403);
  const term=await tx.term.findUnique({where:{id:input.termId}});if(!term)throw accessError("Term not found",404);
  if(actor.role!=="ADMIN"){
   const grant=await tx.teacherSubject.findFirst({where:{teacherId:actor.id,classId:term.classId,subjectId:input.subjectId,isActive:true}});
   if(actor.role!=="TEACHER"||!grant)throw accessError("Not authorized for this subject",403);
  }
  const grades=await tx.grade.findMany({where:{termId:term.id,subjectId:input.subjectId},select:{studentId:true}});
  if(!grades.length)throw accessError("Publish official subject grades before releasing results",409);
  const ids=grades.map((x:any)=>x.studentId);
  const {resultsByStudent}=await loadAuthoritativeReportResults(tx,{classId:term.classId,termId:term.id,studentIds:ids});
  const scope=await tx.gradeContributionScope.findUnique({where:{classId_subjectId_termId:{classId:term.classId,subjectId:input.subjectId,termId:term.id}}});
  if(scope&&scope.mode!=="ACTIVE")throw accessError("Finish the contribution review before release",409);
  const assignments=await tx.assignment.findMany({where:{termId:term.id,teacherSubject:{classId:term.classId,subjectId:input.subjectId},weight:{gt:0},...(scope?{gradeContributionStatus:"INCLUDED"}:{})},select:{id:true,title:true,maxPoints:true,scores:{where:{studentId:{in:ids}},select:{studentId:true,score:true}}},orderBy:[{position:"asc"},{id:"asc"}]});
  let created=0;
  for(const studentId of ids){
   const official=resultsByStudent.get(studentId)?.find((x:any)=>x.subjectId===input.subjectId);
   if(!official||official.finalGrade===null||official.resultSource!=="published-grade"||official.needsRevalidation)throw accessError("Official results need review before release",409);
   const rows=assignments.map((a:any)=>{const score=a.scores.find((x:any)=>x.studentId===studentId)?.score;if(score===null||score===undefined||!Number.isFinite(score)||a.maxPoints<=0)throw accessError("Assignment marks are incomplete. No results released.",409);return {id:a.id,title:a.title,marks:score,maximum:a.maxPoints,percentage:score/a.maxPoints*100};});
   const payload={subjectId:input.subjectId,subjectName:official.subjectName,officialPercentage:official.finalGrade,officialGrade:official.grade??getLetterGrade(official.finalGrade),status:"RELEASED",assignments:rows};
   const existing=await tx.studentGradeRelease.findUnique({where:{studentId_termId_subjectId:{studentId,termId:term.id,subjectId:input.subjectId}}});
   if(existing){if(existing.revokedAt)throw accessError("An earlier release was withdrawn. Review the existing snapshot before re-release.",409);continue;}
   await tx.studentGradeRelease.create({data:{studentId,termId:term.id,subjectId:input.subjectId,releasedById:actor.id,payload}});created++;
  }
  await tx.auditLog.create({data:{actorUserId:String(actor.id),actorRole:actor.role,action:"REPORT_CARDS_PUBLISHED",entityType:"StudentGradeRelease",entityId:`${term.id}:${input.subjectId}`,metadata:{created}}});
  return {created,message:created?"Results released. Assignment marks and official grades are preserved as a snapshot.":"These results were already released. No duplicate created."};
 },{isolationLevel:"Serializable"});
}
