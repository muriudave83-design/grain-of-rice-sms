import {loadStudentAttendance,loadStudentMarks,loadStudentTerms} from "./studentRecords.service";
import {loadReportAttendance} from "./attendance/reportAttendance.service";
import {presentOfficialReportCardSnapshot} from "./reportCardSnapshotPresentation.service";
import {accessError} from "./accountAccess.service";
export const cardSelect={id:true,studentId:true,termId:true,classId:true,total:true,average:true,status:true,publishedAt:true,generatedAt:true,term:{select:{id:true,name:true,academicYear:true,startDate:true,endDate:true}},class:{select:{id:true,name:true}},subjects:{select:{subjectId:true,total:true,average:true,subject:{select:{id:true,name:true}}}}} as const;
export async function studentForUser(client:any,userId:number){
 const s=await client.student.findFirst({where:{userId,isArchived:false},select:{id:true,firstName:true,lastName:true,admissionNo:true,class:{select:{id:true,name:true}}}});
 if(!s)throw accessError("Student account is not linked. Ask the school administrator.",404);return s;
}
export async function publishedCards(client:any,studentId:number,termId?:number){
 return client.reportCard.findMany({where:{studentId,status:"PUBLISHED",...(termId?{termId}:{})},select:cardSelect,orderBy:[{term:{startDate:"desc"}},{id:"desc"}]});
}
export async function studentOverview(client:any,userId:number){
 const student=await studentForUser(client,userId);
 const [cards,{terms}]=await Promise.all([publishedCards(client,student.id),loadStudentTerms(client,student)]);
 const subjects=student.class?await client.classSubject.findMany({where:{classId:student.class.id,subject:{isArchived:false}},select:{subject:{select:{id:true,name:true}}},orderBy:{subject:{name:"asc"}}}):[];
 return {
  studentId:student.id,name:`${student.firstName} ${student.lastName}`.trim(),admissionNo:student.admissionNo,class:student.class,
  subjects:subjects.map((x:any)=>x.subject),
  terms:terms.map((t:any)=>({id:t.id,name:t.name,academicYear:t.academicYear,class:t.class,reportCard:cards.some((c:any)=>c.termId===t.id)?"PUBLISHED":"NOT_YET_PUBLISHED"})),
  reportCards:cards.map((c:any)=>({id:c.id,termId:c.termId,termName:c.term.name,academicYear:c.term.academicYear,className:c.class.name,status:c.status,publishedAt:c.publishedAt})),
 };
}
export const studentMarks=async(client:any,userId:number,termId:number)=>loadStudentMarks(client,await studentForUser(client,userId),termId);
export const studentAttendance=async(client:any,userId:number,termId:number)=>loadStudentAttendance(client,await studentForUser(client,userId),termId);
export async function studentCard(client:any,userId:number,termId:number){
 const student=await studentForUser(client,userId);const cards=await publishedCards(client,student.id,termId);
 if(!cards.length)throw accessError("Published report card not available",404);
 const card=cards[0];
 const attendance=(await loadReportAttendance(client,{classId:card.class.id,termId:card.termId,startDate:card.term.startDate,endDate:card.term.endDate,studentIds:[student.id]})).get(student.id)!;
 return {...await presentOfficialReportCardSnapshot(client,card),attendancePresent:attendance.present,attendanceAbsent:attendance.absent,attendanceLate:attendance.late,attendanceState:attendance.state};
}
