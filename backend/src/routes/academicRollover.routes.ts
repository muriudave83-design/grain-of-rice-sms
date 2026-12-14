import {Router} from "express";
import {prisma} from "../prisma/client";
import {authenticate} from "../middlewares/authMiddleware";
import {requireRole} from "../middlewares/rolesMiddleware";
import {rolloverOptions,previewRollover,executeRollover} from "../services/academicRollover.service";
const router=Router();router.use(authenticate,requireRole(["ADMIN"]));
/** Off unless deliberately switched on, so releasing the pupil portal can never run a rollover. */
export const rolloverEnabled=()=>process.env.ACADEMIC_ROLLOVER_ENABLED==="true";
router.use((_req,res,next)=>rolloverEnabled()?next():res.status(403).json({message:"Academic year rollover is switched off."}));
const handle=(fn:any)=>async(req:any,res:any)=>{res.setHeader("Cache-Control","no-store");try{return res.json(await fn(req));}catch(e:any){return res.status(e.status??503).json({message:e.status?e.message:"Rollover outcome is not confirmed. Look up the original operation before retrying."});}};
router.get("/options",handle(()=>rolloverOptions(prisma)));
router.get("/history",handle(()=>prisma.academicRollover.findMany({orderBy:{createdAt:"desc"},take:100,select:{id:true,sourceYear:true,destinationYear:true,status:true,actorId:true,createdAt:true,completedAt:true,result:true}})));
router.get("/:id",handle(async(req:any)=>{const op=await prisma.academicRollover.findUnique({where:{id:req.params.id}});if(!op)throw Object.assign(new Error("Operation not found. No confirmed rollover exists for this identifier."),{status:404});return op;}));
router.post("/preview",handle((req:any)=>previewRollover(prisma,req.user.id,req.body.commandId,req.body.plan)));
router.post("/:id/execute",handle((req:any)=>executeRollover(prisma,req.user.id,req.params.id,req.body.previewHash,req.body.confirmation)));
export default router;
