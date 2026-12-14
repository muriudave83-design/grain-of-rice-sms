import {Router} from "express";
import {prisma} from "../prisma/client";
import {authenticate} from "../middlewares/authMiddleware";
import {requireRole} from "../middlewares/rolesMiddleware";
import {studentOverview,studentMarks,studentAttendance,studentCard} from "../services/studentPortal.service";
import {issueAccountAccess,safeUserSelect} from "../services/accountAccess.service";
export const studentPortalRoutes=Router();
studentPortalRoutes.use(authenticate,requireRole(["STUDENT"]));
const handle=(fn:any)=>async(req:any,res:any)=>{try{res.setHeader("Cache-Control","no-store");return res.json(await fn(req));}catch(e:any){return res.status(e.status??503).json({message:e.status?e.message:"This information is temporarily unavailable. Try again."});}};
studentPortalRoutes.get("/overview",handle((req:any)=>studentOverview(prisma,req.user.id)));
studentPortalRoutes.get("/grades",handle((req:any)=>studentMarks(prisma,req.user.id,Number(req.query.termId))));
studentPortalRoutes.get("/attendance",handle((req:any)=>studentAttendance(prisma,req.user.id,Number(req.query.termId))));
studentPortalRoutes.get("/report-cards",handle(async(req:any)=>(await studentOverview(prisma,req.user.id)).reportCards));
studentPortalRoutes.get("/report-cards/:termId",handle((req:any)=>studentCard(prisma,req.user.id,Number(req.params.termId))));
export const accountAdminRoutes=Router();
// This router is mounted at the shared /api/admin prefix. The administrator check is attached to each
// address, never to the router, so it cannot refuse attendance officers on /api/admin/attendance.
const adminOnly=[authenticate,requireRole(["ADMIN"])];
accountAdminRoutes.get("/accounts",adminOnly,handle(()=>prisma.user.findMany({where:{role:{not:"STUDENT"}},select:{...safeUserSelect,accountTokens:{where:{consumedAt:null,expiresAt:{gt:new Date()}},select:{purpose:true,expiresAt:true}}},orderBy:{id:"asc"}})));
accountAdminRoutes.post("/accounts/:id/access-link",adminOnly,handle((req:any)=>issueAccountAccess(prisma,Number(req.params.id),req.body.purpose==="RESET"?"RESET":"ACTIVATE",req.user.id)));
