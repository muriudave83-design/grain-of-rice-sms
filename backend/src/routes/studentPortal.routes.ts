import {Router} from "express";
import {prisma} from "../prisma/client";
import {authenticate} from "../middlewares/authMiddleware";
import {requireRole} from "../middlewares/rolesMiddleware";
import {studentOverview,studentGrades,studentCard,releaseSubject} from "../services/studentPortal.service";
import {issueAccountAccess,safeUserSelect,accessError} from "../services/accountAccess.service";
import {randomBytes} from "node:crypto";
import {hashPassword,normalizeEmail} from "../utils/password";
export const studentPortalRoutes=Router();
studentPortalRoutes.use(authenticate,requireRole(["STUDENT"]));
const handle=(fn:any)=>async(req:any,res:any)=>{try{res.setHeader("Cache-Control","no-store");return res.json(await fn(req));}catch(e:any){return res.status(e.status??503).json({message:e.status?e.message:"This information is temporarily unavailable. Try again."});}};
studentPortalRoutes.get("/overview",handle((req:any)=>studentOverview(prisma,req.user.id)));
studentPortalRoutes.get("/grades",handle((req:any)=>studentGrades(prisma,req.user.id,Number(req.query.termId))));
studentPortalRoutes.get("/report-cards",handle(async(req:any)=>(await studentOverview(prisma,req.user.id)).reportCards));
studentPortalRoutes.get("/report-cards/:termId",handle((req:any)=>studentCard(prisma,req.user.id,Number(req.params.termId))));
export const resultReleaseRoutes=Router();
resultReleaseRoutes.use(authenticate,requireRole(["ADMIN","TEACHER"]));
resultReleaseRoutes.get("/options",handle(async(req:any)=>{const grants=await prisma.teacherSubject.findMany({where:{isActive:true,class:{isArchived:false},...(req.user.role==="TEACHER"?{teacherId:req.user.id}:{})},select:{class:{select:{id:true,name:true}},subject:{select:{id:true,name:true}}}});const classes=[...new Map(grants.map(x=>[x.class.id,x.class])).values()];const terms=await prisma.term.findMany({where:{classId:{in:classes.map(x=>x.id)}},select:{id:true,classId:true,name:true,academicYear:true},orderBy:{startDate:"desc"}});return {classes,terms,grants};}));
resultReleaseRoutes.post("/release",handle((req:any)=>releaseSubject(prisma,req.user,{termId:Number(req.body.termId),subjectId:Number(req.body.subjectId),confirmation:req.body.confirmation})));
resultReleaseRoutes.post("/:id/withdraw",handle(async(req:any)=>{const record=await prisma.studentGradeRelease.findUnique({where:{id:req.params.id}});if(!record)throw accessError("Release not found",404);const term=await prisma.term.findUnique({where:{id:record.termId}});if(req.user.role!=="ADMIN"&&!await prisma.teacherSubject.findFirst({where:{teacherId:req.user.id,classId:term!.classId,subjectId:record.subjectId,isActive:true}}))throw accessError("Not authorized",403);if(req.body.confirmation!=="WITHDRAW RESULTS")throw accessError("Confirm WITHDRAW RESULTS");await prisma.$transaction([prisma.studentGradeRelease.update({where:{id:record.id},data:{revokedAt:new Date()}}),prisma.auditLog.create({data:{actorUserId:String(req.user.id),actorRole:req.user.role,action:"REPORT_CARDS_UNPUBLISHED",entityType:"StudentGradeRelease",entityId:record.id}})]);return {message:"Assignment release withdrawn. Published report cards are unchanged. The original release snapshot is retained."};}));
export const accountAdminRoutes=Router();
// This router is mounted at the shared /api/admin prefix. The administrator check is attached to each
// address, never to the router, so it cannot refuse attendance officers on /api/admin/attendance.
const adminOnly=[authenticate,requireRole(["ADMIN"])];
accountAdminRoutes.get("/accounts",adminOnly,handle(()=>prisma.user.findMany({select:{...safeUserSelect,accountTokens:{where:{consumedAt:null,expiresAt:{gt:new Date()}},select:{purpose:true,expiresAt:true}}},orderBy:{id:"asc"}})));
accountAdminRoutes.post("/accounts/:id/access-link",adminOnly,handle((req:any)=>issueAccountAccess(prisma,Number(req.params.id),req.body.purpose==="RESET"?"RESET":"ACTIVATE",req.user.id)));
accountAdminRoutes.post("/students/:id/provision-account",adminOnly,handle(async(req:any)=>{
 const studentId=Number(req.params.id);const email=typeof req.body.email==="string"?normalizeEmail(req.body.email):"";if(!email||!email.includes("@"))throw accessError("Enter the student's individual login email");
 const password=await hashPassword(randomBytes(32).toString("base64url"));
 const user=await prisma.$transaction(async tx=>{const student=await tx.student.findUnique({where:{id:studentId}});if(!student||student.isArchived)throw accessError("Active student not found",404);if(student.userId)throw accessError("Student already has an account",409);const user=await tx.user.create({data:{name:`${student.firstName} ${student.lastName}`,email,password,role:"STUDENT",mustChangePassword:true},select:safeUserSelect});const linked=await tx.student.updateMany({where:{id:student.id,userId:null,isArchived:false},data:{userId:user.id}});if(linked.count!==1)throw accessError("Student account changed. Reload before continuing.",409);return user;});
 return {user,...await issueAccountAccess(prisma,user.id,"ACTIVATE",req.user.id)};
}));
