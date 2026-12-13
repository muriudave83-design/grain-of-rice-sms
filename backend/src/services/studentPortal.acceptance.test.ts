import test,{before,after} from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {PrismaClient} from "@prisma/client";
import {hashPassword} from "../utils/password";
import {calculatePointsPercentage} from "./assignmentPointsPercentage.service";
import {issueAccountAccess,completeAccountAccess} from "./accountAccess.service";
import {releaseSubject} from "./studentPortal.service";
const url=new URL(process.env.DATABASE_URL??"invalid:");
assert.equal(url.hostname,"127.0.0.1");assert.equal(url.port,"55496");assert.equal(url.pathname,"/grain_portal_acceptance_20261211");
process.env.JWT_SECRET=randomBytes(40).toString("hex");
const {app}=require("../server");const {prisma:serverPrisma}=require("../prisma/client");
const db=new PrismaClient();let server:any;let base:string;let a:any,b:any,admin:any,teacher:any,parent:any,schoolClass:any,subject:any,term:any,assignment:any;let tokenA:string,tokenB:string,tokenAdmin:string,tokenTeacher:string;const password=randomBytes(24).toString("base64url");const suffix=Date.now();
async function request(path:string,token?:string,body?:any,method=body?"POST":"GET"){
 const res=await fetch(base+path,{method,headers:{...(token?{Authorization:`Bearer ${token}`} :{}),...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
 return {status:res.status,data:res.headers.get("content-type")?.includes("json")?await res.json():await res.text()};
}
async function login(user:any){const r=await request("/api/auth/login",undefined,{email:user.email,password});assert.equal(r.status,200);assert.ok(r.data.token);return r.data.token;}
before(async()=>{
 const identity=await db.$queryRawUnsafe<any[]>("SELECT current_database() AS db, current_setting('data_directory') AS directory, system_identifier::text AS cluster FROM pg_control_system()");
 assert.equal(identity[0].cluster,"7717883036705926092");assert.match(identity[0].directory,/GrainOfRice.*student-portal-acceptance-20261211/);
 const hashed=await hashPassword(password);const user=(name:string,role:any)=>db.user.create({data:{name:`Synthetic ${name}`,email:`${name}-${suffix}@example.invalid`,password:hashed,role,mustChangePassword:false}});
 [admin,teacher,parent]=await Promise.all([user("admin","ADMIN"),user("teacher","TEACHER"),user("parent","PARENT")]);
 schoolClass=await db.class.create({data:{name:`Synthetic Class ${suffix}`}});subject=await db.subject.create({data:{name:`Synthetic Mathematics ${suffix}`}});
 await db.classSubject.create({data:{classId:schoolClass.id,subjectId:subject.id}});
 term=await db.term.create({data:{classId:schoolClass.id,name:"Term 3",academicYear:"2026",startDate:new Date("2026-09-01"),endDate:new Date("2026-12-01")}});
 const ua=await user("student-a","STUDENT"),ub=await user("student-b","STUDENT");
 a=await db.student.create({data:{firstName:"Synthetic",lastName:"A",admissionNo:`SYN-A-${suffix}`,classId:schoolClass.id,userId:ua.id}});a.user=ua;
 b=await db.student.create({data:{firstName:"Synthetic",lastName:"B",admissionNo:`SYN-B-${suffix}`,classId:schoolClass.id,userId:ub.id}});b.user=ub;
 const ts=await db.teacherSubject.create({data:{classId:schoolClass.id,subjectId:subject.id,teacherId:teacher.id}});
 assignment=await db.assignment.create({data:{title:"Synthetic released assignment",termId:term.id,teacherSubjectId:ts.id,maxPoints:100,gradeContributionStatus:"INCLUDED"}});
 await db.score.createMany({data:[{studentId:a.id,assignmentId:assignment.id,score:70,maxPoints:100},{studentId:b.id,assignmentId:assignment.id,score:80,maxPoints:100}]});
 await db.grade.createMany({data:[{studentId:a.id,termId:term.id,subjectId:subject.id,total:70,average:70},{studentId:b.id,termId:term.id,subjectId:subject.id,total:80,average:80}]});
 server=await new Promise<any>(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});base=`http://127.0.0.1:${server.address().port}`;
 tokenA=await login(ua);tokenB=await login(ub);tokenAdmin=await login(admin);tokenTeacher=await login(teacher);
});
after(async()=>{if(server)await new Promise<void>(resolve=>server.close(()=>resolve()));await serverPrisma.$disconnect();await db.$disconnect();});
test("approved total-points formula, zero and missing values",()=>{
 const rows=(values:number[][])=>values.map(([score,maxPoints],id)=>({id,maxPoints,scores:[{studentId:1,score}]}));
 assert.equal(calculatePointsPercentage(1,rows([[10,10],[10,90]])),20);assert.equal(calculatePointsPercentage(1,rows([[18,20],[30,50],[8,10]])),70);
 assert.equal(calculatePointsPercentage(1,rows([[0,20]])),0);assert.equal(calculatePointsPercentage(1,[{maxPoints:20,scores:[]}]),null);
});
test("debug endpoint removed, public privileged registration denied, safe login projection",async()=>{
 assert.equal((await request("/debug/users")).status,404);assert.equal((await request("/api/auth/register",undefined,{name:"Synthetic",email:"unauthorized@example.invalid",role:"TEACHER"})).status,403);
 const r=await request("/api/auth/me",tokenA);assert.equal(r.status,200);assert.equal(r.data.password,undefined);assert.equal(r.data.authVersion,undefined);
 assert.equal((await request(`/api/students/${a.id}`,tokenA)).data.password,undefined);
});
test("student ownership and unpublished alternatives are fail-closed",async()=>{
 assert.equal((await request(`/api/students/${b.id}`,tokenA)).status,403);
 assert.equal((await request(`/api/reports/student/${b.id}?termId=${term.id}`,tokenA)).status,403);
 assert.equal((await request(`/api/reports/student/${a.id}?termId=${term.id}`,tokenA)).status,404);
 assert.equal((await request(`/api/student-portal/grades?termId=${term.id}&studentId=${b.id}`,tokenA)).data.subjects.length,0);
 assert.equal((await request(`/api/result-releases/release`,tokenA,{termId:term.id,subjectId:subject.id,confirmation:"RELEASE RESULTS"})).status,403);
});
test("authorized release, original snapshot and duplicate replay",async()=>{
 const r=await request("/api/result-releases/release",tokenTeacher,{termId:term.id,subjectId:subject.id,confirmation:"RELEASE RESULTS"});assert.equal(r.status,200);assert.equal(r.data.created,2);
 const again=await releaseSubject(db,{id:admin.id,role:"ADMIN"},{termId:term.id,subjectId:subject.id,confirmation:"RELEASE RESULTS"});assert.equal(again.created,0);
 const mine=await request(`/api/student-portal/grades?termId=${term.id}`,tokenA);assert.equal(mine.data.subjects[0].officialPercentage,70);assert.equal(mine.data.subjects[0].assignments[0].marks,70);
 const theirs=await request(`/api/student-portal/grades?termId=${term.id}`,tokenB);assert.equal(theirs.data.subjects[0].officialPercentage,80);
 assert.equal(await db.studentGradeRelease.count({where:{termId:term.id}}),2);
 const release=await db.studentGradeRelease.findFirstOrThrow({where:{studentId:a.id,termId:term.id}});
 await assert.rejects(db.studentGradeRelease.update({where:{id:release.id},data:{payload:{tampered:true}}}));
});
test("report-card list/detail/PDF enforce publication and ownership; promotion preserves history",async()=>{
 const card=await db.reportCard.create({data:{studentId:a.id,classId:schoolClass.id,termId:term.id,total:70,average:70,status:"GENERATED",subjects:{create:{subjectId:subject.id,total:70,average:70}}}});
 assert.equal((await request(`/api/student-portal/report-cards/${term.id}`,tokenA)).status,404);assert.equal((await request(`/api/report-cards/${card.id}/pdf`,tokenA)).status,403);
 await db.reportCard.update({where:{id:card.id},data:{status:"PUBLISHED",publishedAt:new Date()}});
 assert.equal((await request("/api/report-cards/me",tokenA)).data[0].termId,term.id);
 assert.equal((await request(`/api/student-portal/report-cards/${term.id}`,tokenB)).status,404);assert.equal((await request(`/api/report-cards/${card.id}/pdf`,tokenB)).status,403);
 const next=await db.class.create({data:{name:`Synthetic Next ${suffix}`}});await db.student.update({where:{id:a.id},data:{classId:next.id}});
 const overview=await request("/api/student-portal/overview",tokenA);assert.equal(overview.data.terms[0].id,term.id);assert.equal((await request(`/api/student-portal/report-cards/${term.id}`,tokenA)).data.subjects[0].finalScore,70);
});
test("activation is hashed, expiring, single-use and password reset invalidates old sessions only after confirmation",async()=>{
 const u=await db.user.create({data:{name:"Synthetic Pending",email:`pending-${suffix}@example.invalid`,role:"STUDENT",password:await hashPassword(randomBytes(32).toString("base64url"))}});
 const issued=await issueAccountAccess(db,u.id,"ACTIVATE",admin.id);const raw=issued.activationPath.split("=")[1];const stored=await db.accountAccessToken.findFirstOrThrow({where:{userId:u.id}});assert.notEqual(stored.tokenHash,raw);assert.equal(stored.tokenHash.length,64);
 const chosen=randomBytes(24).toString("base64url");const complete=await request("/api/auth/complete-account",undefined,{token:raw,password:chosen});assert.equal(complete.status,200);
 assert.equal((await request("/api/auth/complete-account",undefined,{token:raw,password:chosen})).status,400);
 const logged=await request("/api/auth/login",undefined,{email:u.email,password:chosen});assert.equal(logged.status,200);
 const reset=await issueAccountAccess(db,u.id,"RESET",admin.id);assert.equal((await request("/api/auth/me",logged.data.token)).status,200);
 await completeAccountAccess(db,reset.activationPath.split("=")[1],randomBytes(24).toString("base64url"));assert.equal((await request("/api/auth/me",logged.data.token)).status,401);
 const expired=await issueAccountAccess(db,u.id,"RESET",admin.id);await db.accountAccessToken.updateMany({where:{userId:u.id,consumedAt:null},data:{expiresAt:new Date(0)}});
 await assert.rejects(completeAccountAccess(db,expired.activationPath.split("=")[1],chosen));
});
test("assigned teacher and parent workflows retain authority without unpublished alternatives",async()=>{
 const parentRecord=await db.parent.create({data:{name:"Synthetic authorized parent",userId:parent.id,students:{create:{studentId:a.id}}}});
 const parentToken=await login(parent);
 const view=await request(`/api/gradebook/parent/student/${a.id}?termId=${term.id}`,parentToken);assert.equal(view.status,200);assert.equal(view.data.subjects[0].finalScore,70);assert.deepEqual(view.data.subjects[0].details,[]);
 assert.equal((await request(`/api/gradebook/parent/student/${b.id}`,parentToken)).status,403);
 assert.equal((await request("/api/result-releases/options",tokenTeacher)).status,200);
 assert.equal((await request(`/api/admin/accounts/${a.user.id}/access-link`,tokenTeacher,{purpose:"RESET"})).status,403);
 const card=await db.reportCard.findFirstOrThrow({where:{studentId:a.id,termId:term.id}});assert.equal((await request(`/api/report-cards/${card.id}/pdf`,tokenA)).status,200);
});
test("failed release rolls back earlier snapshot writes and foreign subject authority is denied",async()=>{
 const draftTerm=await db.term.create({data:{classId:schoolClass.id,name:"Term 2",academicYear:"2026",startDate:new Date("2026-05-01"),endDate:new Date("2026-08-01")}});
 const ts=await db.teacherSubject.findFirstOrThrow({where:{classId:schoolClass.id,subjectId:subject.id}});
 const incomplete=await db.assignment.create({data:{title:"Synthetic incomplete release",termId:draftTerm.id,teacherSubjectId:ts.id,maxPoints:100,gradeContributionStatus:"INCLUDED"}});
 await db.score.create({data:{studentId:a.id,assignmentId:incomplete.id,score:70,maxPoints:100}});
 await db.grade.createMany({data:[{studentId:a.id,termId:draftTerm.id,subjectId:subject.id,total:70,average:70},{studentId:b.id,termId:draftTerm.id,subjectId:subject.id,total:80,average:80}]});
 await assert.rejects(releaseSubject(db,{id:admin.id,role:"ADMIN"},{termId:draftTerm.id,subjectId:subject.id,confirmation:"RELEASE RESULTS"}));assert.equal(await db.studentGradeRelease.count({where:{termId:draftTerm.id}}),0);
 const outsider=await db.user.create({data:{name:"Synthetic unrelated teacher",email:`outsider-${suffix}@example.invalid`,password:await hashPassword(password),role:"TEACHER",mustChangePassword:false}});
 await assert.rejects(releaseSubject(db,{id:outsider.id,role:"TEACHER"},{termId:term.id,subjectId:subject.id,confirmation:"RELEASE RESULTS"}), (e:any)=>e.status===403);
});
test("concurrent token consumption succeeds once; password changes cannot target a body-supplied user",async()=>{
 const u=await db.user.create({data:{name:"Synthetic recovery concurrency",email:`concurrent-${suffix}@example.invalid`,password:await hashPassword(password),role:"STUDENT",mustChangePassword:false}});
 const issued=await issueAccountAccess(db,u.id,"RESET",admin.id);const newPassword=randomBytes(24).toString("base64url");
 const outcomes=await Promise.allSettled([completeAccountAccess(db,issued.activationPath.split("=")[1],newPassword),completeAccountAccess(db,issued.activationPath.split("=")[1],newPassword)]);assert.equal(outcomes.filter(x=>x.status==="fulfilled").length,1);
 const authenticated=await request("/api/auth/login",undefined,{email:u.email,password:newPassword});assert.equal(authenticated.status,200);
 const before=await db.user.findUniqueOrThrow({where:{id:b.user.id},select:{password:true,authVersion:true}});
 const changed=await request("/api/auth/change-password",authenticated.data.token,{userId:b.user.id,currentPassword:newPassword,newPassword:randomBytes(24).toString("base64url")},"PATCH");assert.equal(changed.status,200);
 assert.deepEqual(await db.user.findUniqueOrThrow({where:{id:b.user.id},select:{password:true,authVersion:true}}),before);assert.equal((await request("/api/auth/me",authenticated.data.token)).status,401);
});
test("concurrent provisioning cannot replace an existing link or leave a second account",async()=>{
 const pending=await db.student.create({data:{firstName:"Synthetic",lastName:"Provision concurrency",admissionNo:`PROVISION-${suffix}`,classId:schoolClass.id}});
 const emails=[`one-${suffix}@example.invalid`,`two-${suffix}@example.invalid`];
 const outcomes=await Promise.all(emails.map(email=>request(`/api/admin/students/${pending.id}/provision-account`,tokenAdmin,{email})));
 assert.deepEqual(outcomes.map(x=>x.status).sort(),[200,409]);assert.equal(await db.user.count({where:{email:{in:emails}}}),1);
 const linked=await db.student.findUniqueOrThrow({where:{id:pending.id}});assert.equal(linked.userId,outcomes.find(x=>x.status===200)!.data.user.id);
});
test("withdrawal hides released assignment marks but does not rewrite published cards",async()=>{
 const release=await db.studentGradeRelease.findFirstOrThrow({where:{studentId:b.id,termId:term.id}});
 assert.equal((await request(`/api/result-releases/${release.id}/withdraw`,tokenA,{confirmation:"WITHDRAW RESULTS"})).status,403);
 assert.equal((await request(`/api/result-releases/${release.id}/withdraw`,tokenAdmin,{confirmation:"WITHDRAW RESULTS"})).status,200);
 assert.deepEqual((await request(`/api/student-portal/grades?termId=${term.id}`,tokenB)).data.subjects,[]);
 assert.equal((await db.reportCard.findFirstOrThrow({where:{studentId:a.id,termId:term.id}})).status,"PUBLISHED");
});
test("original synthetic marks, official grades and published snapshot values remain unchanged",async()=>{
 assert.equal((await db.score.findUniqueOrThrow({where:{studentId_assignmentId:{studentId:a.id,assignmentId:assignment.id}}})).score,70);
 assert.equal((await db.score.findUniqueOrThrow({where:{studentId_assignmentId:{studentId:b.id,assignmentId:assignment.id}}})).score,80);
 assert.equal((await db.grade.findUniqueOrThrow({where:{studentId_subjectId_termId:{studentId:a.id,subjectId:subject.id,termId:term.id}}})).total,70);
 assert.equal((await db.reportCard.findFirstOrThrow({where:{studentId:a.id,termId:term.id},include:{subjects:true}})).subjects[0].total,70);
});
test("revoked account and unauthorized administration denied; throttle is persisted",async()=>{
 assert.equal((await request("/api/admin/accounts",tokenA)).status,403);
 await db.user.update({where:{id:b.user.id},data:{isActive:false}});assert.equal((await request("/api/auth/me",tokenB)).status,403);
 let result:any;for(let i=0;i<11;i++)result=await request("/api/auth/login",undefined,{email:"missing@example.invalid",password:"not-a-real-password"});assert.equal(result.status,429);
 assert.ok(await db.authThrottle.count()>0);
});
