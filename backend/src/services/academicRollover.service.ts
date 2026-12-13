import {createHash} from "node:crypto";
import {Prisma} from "@prisma/client";
export const rolloverError=(message:string,status=400)=>Object.assign(new Error(message),{status});
const digest=(value:any)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const positive=(v:any)=>Number.isSafeInteger(v)&&v>0;
export type RolloverPlan={sourceYear:string;destinationYear:string;term:{name:string;startDate:string;endDate:string};mappings:{sourceClassId:number;destinationClassId:number}[];exceptions:{studentId:number;action:"PROMOTE"|"REPEAT"|"GRADUATE"|"LEAVE";destinationClassId?:number}[];teaching:{classId:number;subjectId:number;teacherId:number}[]};
function normalize(raw:any):RolloverPlan {
 if(!raw||!/^\d{4}$/.test(raw.sourceYear)||!/^\d{4}$/.test(raw.destinationYear)||Number(raw.destinationYear)<=Number(raw.sourceYear))throw rolloverError("Select a later destination academic year");
 const term=raw.term;const start=new Date(term?.startDate),end=new Date(term?.endDate);
 if(!term?.name?.trim()||!Number.isFinite(+start)||!Number.isFinite(+end)||start>=end||start.getUTCFullYear()!==Number(raw.destinationYear)||end.getUTCFullYear()!==Number(raw.destinationYear))throw rolloverError("Enter a term name and valid dates in the destination year");
 if(!Array.isArray(raw.mappings)||!raw.mappings.length||raw.mappings.some((x:any)=>!positive(x.sourceClassId)||!positive(x.destinationClassId)))throw rolloverError("Map each source class to an active destination");
 if(new Set(raw.mappings.map((x:any)=>x.sourceClassId)).size!==raw.mappings.length)throw rolloverError("Duplicate source class mapping");
 const exceptions=raw.exceptions??[],teaching=raw.teaching??[];
 if(!Array.isArray(exceptions)||exceptions.some((x:any)=>!positive(x.studentId)||!["PROMOTE","REPEAT","GRADUATE","LEAVE"].includes(x.action)||(["PROMOTE","REPEAT"].includes(x.action)&&!positive(x.destinationClassId))))throw rolloverError("Select a valid action and destination for each exception");
 if(new Set(exceptions.map((x:any)=>x.studentId)).size!==exceptions.length)throw rolloverError("Duplicate student exception");
 if(!Array.isArray(teaching)||teaching.some((x:any)=>![x.classId,x.subjectId,x.teacherId].every(positive))||new Set(teaching.map((x:any)=>`${x.classId}/${x.subjectId}`)).size!==teaching.length)throw rolloverError("Select one authorized teacher per destination class subject");
 return {sourceYear:raw.sourceYear,destinationYear:raw.destinationYear,term:{name:term.name.trim(),startDate:start.toISOString(),endDate:end.toISOString()},mappings:raw.mappings.map((x:any)=>({sourceClassId:x.sourceClassId,destinationClassId:x.destinationClassId})).sort((a:any,b:any)=>a.sourceClassId-b.sourceClassId),exceptions:exceptions.map((x:any)=>({studentId:x.studentId,action:x.action,...(["PROMOTE","REPEAT"].includes(x.action)?{destinationClassId:x.destinationClassId}:{})})).sort((a:any,b:any)=>a.studentId-b.studentId),teaching:teaching.map((x:any)=>({classId:x.classId,subjectId:x.subjectId,teacherId:x.teacherId})).sort((a:any,b:any)=>a.classId-b.classId||a.subjectId-b.subjectId)};
}
async function admin(tx:any,actorId:number){if(!await tx.user.findFirst({where:{id:actorId,role:"ADMIN",isActive:true,isArchived:false,mustChangePassword:false}}))throw rolloverError("Administrator access required",403);}
export async function rolloverOptions(client:any){
 const [classes,terms,students,teachers,subjects,grants]=await Promise.all([
 client.class.findMany({where:{isArchived:false},select:{id:true,name:true,classSubjects:{select:{subjectId:true}}},orderBy:{id:"asc"}}),client.term.findMany({orderBy:{id:"asc"}}),
 client.student.findMany({where:{isArchived:false,placementStatus:"ENROLLED"},select:{id:true,firstName:true,lastName:true,classId:true},orderBy:{id:"asc"}}),
 client.user.findMany({where:{role:"TEACHER",isActive:true,isArchived:false},select:{id:true,name:true},orderBy:{id:"asc"}}),client.subject.findMany({where:{isArchived:false},select:{id:true,name:true},orderBy:{id:"asc"}}),
 client.teacherSubject.findMany({where:{isActive:true},select:{teacherId:true,classId:true,subjectId:true},orderBy:{id:"asc"}})]);
 return {classes,terms,students,teachers,subjects,grants};
}
async function inspect(tx:any,plan:RolloverPlan){
 const classes=await tx.class.findMany({where:{isArchived:false},include:{classSubjects:true},orderBy:{id:"asc"}});
 const terms=await tx.term.findMany({where:{academicYear:plan.sourceYear},orderBy:{id:"asc"}});const termIds=terms.map((x:any)=>x.id);
 const students=await tx.student.findMany({where:{isArchived:false,placementStatus:"ENROLLED"},include:{classEnrollments:{orderBy:{id:"asc"}}},orderBy:{id:"asc"}});
 const [cards,grades,scores,assessmentScores,attendance,grants,reviews,teachers,destinationTerms,assignments]=await Promise.all([
 tx.reportCard.findMany({where:{termId:{in:termIds}},include:{subjects:true},orderBy:{id:"asc"}}),tx.grade.findMany({where:{termId:{in:termIds}},orderBy:{id:"asc"}}),
 tx.score.findMany({where:{assignment:{termId:{in:termIds}}},include:{assignment:{include:{teacherSubject:true}}},orderBy:{id:"asc"}}),
 tx.assessmentScore.findMany({where:{assessment:{termId:{in:termIds}}},include:{assessment:true},orderBy:{id:"asc"}}),
 tx.attendanceSession.findMany({where:{termId:{in:termIds}},include:{entries:true},orderBy:{id:"asc"}}),
 tx.teacherSubject.findMany({orderBy:{id:"asc"}}),tx.gradeContributionScope.findMany({where:{termId:{in:termIds}},orderBy:{id:"asc"}}),
 tx.user.findMany({where:{role:"TEACHER",isActive:true,isArchived:false},select:{id:true},orderBy:{id:"asc"}}),tx.term.findMany({where:{academicYear:plan.destinationYear},orderBy:{id:"asc"}}),tx.assignment.findMany({where:{termId:{in:termIds}},orderBy:{id:"asc"}})]);
 const errors:string[]=[];const warnings:string[]=[];
 if(!terms.length)errors.push("Source year has no configured terms");
 if(terms.some((t:any)=>new Date(t.endDate)>=new Date(plan.term.startDate)))errors.push("Destination term must start after every source-year term ends");
 if(destinationTerms.length)errors.push("Destination year already has terms; a separate reviewed continuation is required");
 for(const t of terms)if(t.isActive||!t.isLocked)errors.push(`Close and lock ${t.name} for class ${t.classId} using the existing term workflow before rollover`);
 if(cards.some((x:any)=>x.status!=="PUBLISHED"))errors.push("Source year contains unpublished report cards");
 if(attendance.some((x:any)=>x.status!=="SUBMITTED"))errors.push("Source year contains unfinished attendance sessions");
 if(reviews.some((x:any)=>x.mode!=="ACTIVE"))errors.push("Source year contains unapproved contribution reviews");
 const map=new Map(plan.mappings.map(x=>[x.sourceClassId,x.destinationClassId]));const exceptions=new Map(plan.exceptions.map(x=>[x.studentId,x]));
 const activeIds=new Set(classes.map((x:any)=>x.id));
 for(const m of plan.mappings)if(!activeIds.has(m.sourceClassId)||!activeIds.has(m.destinationClassId))errors.push("Source and destination classes must be active");
 for(const x of plan.exceptions)if(!students.some((s:any)=>s.id===x.studentId))errors.push("Exception does not belong to an eligible student");
 const rows:any[]=[];
 for(const s of students){
  if(!terms.some((t:any)=>t.classId===s.classId))errors.push(`Student ${s.id}: no configured source-year term for the current class`);
  const current=s.classEnrollments.filter((x:any)=>x.status==="CURRENT");
  if(current.length!==1||current[0]?.classId!==s.classId||current[0]?.academicYear!==plan.sourceYear){errors.push(`Student ${s.id}: current enrollment year/class is missing or inconsistent; resolve from documented evidence`);continue;}
  const decision=exceptions.get(s.id);const action=decision?.action??"PROMOTE";const destination=["PROMOTE","REPEAT"].includes(action)?decision?.destinationClassId??map.get(s.classId):null;
  if(["PROMOTE","REPEAT"].includes(action)&&(!destination||!activeIds.has(destination)))errors.push(`Student ${s.id}: select an active destination class`);
  rows.push({studentId:s.id,name:`${s.firstName} ${s.lastName}`,sourceClassId:s.classId,enrollmentId:current[0].id,action,destinationClassId:destination??null});
 }
 if(!rows.length)errors.push("No students with verified source-year current enrollment");
 // Every marked pupil must have an original published report for that term.
 const marked=[...grades,...scores.map((s:any)=>({studentId:s.studentId,termId:s.assignment.termId})),...assessmentScores.map((s:any)=>({studentId:s.studentId,termId:s.assessment.termId}))];
 if(marked.some((x:any)=>!cards.some((c:any)=>c.studentId===x.studentId&&c.termId===x.termId&&c.status==="PUBLISHED")))errors.push("Some marked students have no published source-term report card");
 const destinationIds=[...new Set(rows.filter(x=>x.destinationClassId).map(x=>x.destinationClassId))];
 for(const classId of destinationIds){const c=classes.find((x:any)=>x.id===classId);for(const cs of c?.classSubjects??[])if(!plan.teaching.some(t=>t.classId===classId&&t.subjectId===cs.subjectId))errors.push(`Class ${classId}: review a teacher for every configured subject`);}
 for(const t of plan.teaching)if(!destinationIds.includes(t.classId)||!classes.some((c:any)=>c.id===t.classId&&c.classSubjects.some((cs:any)=>cs.subjectId===t.subjectId))||!teachers.some((x:any)=>x.id===t.teacherId))errors.push("Teacher review contains an invalid destination, subject or inactive teacher");
 warnings.push("Graduation/leaving changes placement only. Student login accounts remain active.","No marks, assignments, attendance, grades or report cards are copied into the new year.");
 const state={classes,terms,students,cards,grades,scores,assessmentScores,attendance,grants,reviews,teachers,destinationTerms,assignments};
 return {hash:digest(state),rows,errors:[...new Set(errors)],warnings,counts:rows.reduce((a:any,x:any)=>({...a,[x.action]:(a[x.action]??0)+1}),{}),destinationIds,terms,grants,assignments};
}
export async function previewRollover(client:any,actorId:number,commandId:string,raw:any){
 if(!/^[a-zA-Z0-9-]{16,80}$/.test(commandId))throw rolloverError("A durable command identifier is required");const plan=normalize(raw),intentHash=digest(plan);
 return client.$transaction(async(tx:any)=>{await admin(tx,actorId);const existing=await tx.academicRollover.findUnique({where:{id:commandId}});if(existing){if(existing.intentHash!==intentHash||existing.actorId!==actorId)throw rolloverError("Command already belongs to a different plan or administrator",409);return existing;}
 const p=await inspect(tx,plan);return tx.academicRollover.create({data:{id:commandId,actorId,sourceYear:plan.sourceYear,destinationYear:plan.destinationYear,intentHash,previewHash:p.hash,plan,preview:{rows:p.rows,errors:p.errors,warnings:p.warnings,counts:p.counts}}});},{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:20000});
}
export async function executeRollover(client:any,actorId:number,id:string,previewHash:string,confirmation:string,options:{failAfterStudent?:number}={}){
 for(let attempt=0;attempt<3;attempt++)try{return await client.$transaction(async(tx:any)=>{
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(62112027)`;await admin(tx,actorId);
 const op=await tx.academicRollover.findUnique({where:{id}});if(!op)throw rolloverError("Rollover preview not found",404);if(op.actorId!==actorId)throw rolloverError("Original administrator must confirm this preview",403);if(op.previewHash!==previewHash)throw rolloverError("Preview identifier does not match",409);
 if(confirmation!==`ROLLOVER ${op.sourceYear} TO ${op.destinationYear}`)throw rolloverError("Type the exact rollover confirmation");
 if(op.status==="COMPLETED")return op;
 if(await tx.academicRollover.findFirst({where:{status:"COMPLETED",OR:[{sourceYear:op.sourceYear},{destinationYear:op.destinationYear}]}}))throw rolloverError("This academic transition has already completed",409);
 const plan=op.plan as RolloverPlan;const p=await inspect(tx,plan);if(p.hash!==op.previewHash)throw rolloverError("Preview is stale. Review current data and create a new preview.",409);if(p.errors.length)throw rolloverError(p.errors.join("; "),409);
 const now=new Date(),terms:any[]=[];
 for(const classId of p.destinationIds)terms.push(await tx.term.create({data:{classId,name:plan.term.name,academicYear:plan.destinationYear,startDate:new Date(plan.term.startDate),endDate:new Date(plan.term.endDate),isActive:true,isLocked:false}}));
 // Freeze existing source-term teaching associations; retain original assignment relationships.
 for(const term of p.terms)for(const g of p.grants.filter((x:any)=>p.assignments.some((a:any)=>a.termId===term.id&&a.teacherSubjectId===x.id)))await tx.academicTeachingAssignment.upsert({where:{termId_teacherSubjectId:{termId:term.id,teacherSubjectId:g.id}},create:{termId:term.id,teacherSubjectId:g.id,teacherId:g.teacherId,classId:g.classId,subjectId:g.subjectId},update:{}});
 // Stop old operational teacher grants only for reviewed destination class/subject pairs.
 for(const g of plan.teaching)await tx.teacherSubject.updateMany({where:{classId:g.classId,subjectId:g.subjectId,teacherId:{not:g.teacherId}},data:{isActive:false}});
 for(const g of plan.teaching){const grant=await tx.teacherSubject.upsert({where:{teacherId_subjectId_classId:{teacherId:g.teacherId,subjectId:g.subjectId,classId:g.classId}},create:{...g,isActive:true},update:{isActive:true}});const term=terms.find(x=>x.classId===g.classId);await tx.academicTeachingAssignment.create({data:{...g,termId:term.id,teacherSubjectId:grant.id}});}
 let processed=0;
 for(const row of p.rows){await tx.studentClassEnrollment.update({where:{id:row.enrollmentId},data:{status:"HISTORICAL",endedAt:now}});
 if(row.destinationClassId){const c=await tx.class.findUnique({where:{id:row.destinationClassId}});await tx.studentClassEnrollment.create({data:{studentId:row.studentId,classId:c.id,classNameSnapshot:c.name,academicYear:plan.destinationYear,startedAt:now,status:"CURRENT",source:`ROLLOVER:${id}`}});}
 await tx.student.update({where:{id:row.studentId},data:{classId:row.destinationClassId,placementStatus:row.action==="GRADUATE"?"GRADUATED":row.action==="LEAVE"?"LEFT":"ENROLLED"}});
 if(options.failAfterStudent&&++processed===options.failAfterStudent)throw rolloverError("Injected disposable-test transaction failure",503);
 }
 const result={counts:p.counts,students:p.rows,termIds:terms.map(x=>x.id),accountsDeactivated:0,copiedMarks:0};
 await tx.auditLog.create({data:{actorUserId:String(actorId),actorRole:"ADMIN",action:"USER_UPDATED",entityType:"AcademicRollover",entityId:id,metadata:{sourceYear:op.sourceYear,destinationYear:op.destinationYear,counts:p.counts}}});
 return tx.academicRollover.update({where:{id},data:{status:"COMPLETED",result,completedAt:now}});
 },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:20000});}catch(e:any){if(e.code==="P2034"&&attempt<2)continue;throw e;}
}
