// Synthetic disposable acceptance fixtures only; never called by application routes.
import {randomBytes} from "node:crypto";
import {hashPassword} from "../utils/password";
export async function createRolloverFixture(db:any){
 const suffix=Date.now(),password=randomBytes(24).toString("base64url"),hash=await hashPassword(password);
 const user=(name:string,role:string)=>db.user.create({data:{name:`Synthetic ${name}`,email:`roll-${name.toLowerCase()}-${suffix}@example.invalid`,role,password:hash,mustChangePassword:false}});
 const admin=await user("admin","ADMIN"),teacher=await user("teacher","TEACHER"),replacementTeacher=await user("replacement","TEACHER");
 const classes=[];for(const name of ["Source","Next","Exception"])classes.push(await db.class.create({data:{name:`Synthetic ${name} ${suffix}`}}));
 const subject=await db.subject.create({data:{name:`Synthetic Mathematics ${suffix}`}});
 for(const c of classes)await db.classSubject.create({data:{classId:c.id,subjectId:subject.id}});
 const source=classes[0],term=await db.term.create({data:{classId:source.id,name:"Term 3",academicYear:"2026",startDate:new Date("2026-09-01"),endDate:new Date("2026-12-01"),isActive:false,isLocked:true}});
 const grant=await db.teacherSubject.create({data:{classId:source.id,subjectId:subject.id,teacherId:teacher.id}});
 const assignment=await db.assignment.create({data:{teacherSubjectId:grant.id,termId:term.id,title:"Original historical assignment",maxPoints:100,isLocked:true}});
 const pupils=[];
 for(const name of ["Promote","Repeat","Graduate","Exception","Leave"]){const account=await user(name,"STUDENT");const s=await db.student.create({data:{firstName:"Synthetic",lastName:name,admissionNo:`ROLL-${name}-${suffix}`,classId:source.id,userId:account.id}});await db.studentClassEnrollment.create({data:{studentId:s.id,classId:source.id,classNameSnapshot:source.name,status:"CURRENT",academicYear:"2026",source:"SYNTHETIC_DOCUMENTED_FIXTURE",startedAt:new Date("2026-01-01")}});await db.score.create({data:{studentId:s.id,assignmentId:assignment.id,score:70,maxPoints:100}});await db.grade.create({data:{studentId:s.id,subjectId:subject.id,termId:term.id,total:70,average:70}});await db.reportCard.create({data:{studentId:s.id,termId:term.id,classId:source.id,total:70,average:70,status:"PUBLISHED",publishedAt:new Date(),subjects:{create:{subjectId:subject.id,total:70,average:70}}}});pupils.push({...s,account});}
 const attendance=await db.attendanceSession.create({data:{classId:source.id,termId:term.id,teacherId:teacher.id,date:new Date("2026-11-10"),status:"SUBMITTED",entries:{create:pupils.map(s=>({studentId:s.id,status:"PRESENT"}))}}});
 const plan={sourceYear:"2026",destinationYear:"2027",term:{name:"Term 1",startDate:"2027-01-05",endDate:"2027-04-01"},mappings:[{sourceClassId:source.id,destinationClassId:classes[1].id}],exceptions:[{studentId:pupils[1].id,action:"REPEAT",destinationClassId:source.id},{studentId:pupils[2].id,action:"GRADUATE"},{studentId:pupils[3].id,action:"PROMOTE",destinationClassId:classes[2].id},{studentId:pupils[4].id,action:"LEAVE"}],teaching:classes.map(c=>({classId:c.id,subjectId:subject.id,teacherId:c.id===source.id?replacementTeacher.id:teacher.id}))};
 return {admin,teacher,replacementTeacher,classes,subject,term,grant,assignment,pupils,attendance,plan,password};
}
