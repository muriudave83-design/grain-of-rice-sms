import {randomBytes} from "node:crypto";
import {canViewSchoolGradebooks} from "../services/schoolGradebookViewerAccess";
import {Request,Response} from "express";
import jwt from "jsonwebtoken";
import {prisma} from "../prisma/client";
import {verifyPassword,hashPassword} from "../utils/password";
import {findLoginUser,loginIdentifier} from "../services/studentAccount.service";
import {jwtSecret} from "../utils/jwtConfiguration";
import {safeUserSelect,validateNewPassword} from "../services/accountAccess.service";
const dummyPasswordHash=hashPassword(randomBytes(32).toString("base64url"));
export const registerUser=async(_req:Request,res:Response)=>res.status(403).json({message:"Ask the school administrator to create your account."});
export const loginUser=async(req:Request,res:Response)=>{
 try{
  const identifier=loginIdentifier(req.body);
  const password=req.body?.password;
  if(!identifier||typeof password!=="string"||password.length>256)return res.status(400).json({message:"Enter your email or admission number, and your password"});
  const user=await findLoginUser(prisma,identifier);
  const valid=await verifyPassword(password,user?.password??await dummyPasswordHash);
  if(!user||!user.isActive||user.isArchived||!valid)return res.status(401).json({message:"Invalid credentials"});
  if(user.mustChangePassword)return res.status(403).json({message:user.role==="STUDENT"?"Ask the school administrator for a new password slip.":"Activate your account using a private link from the school administrator.",requireActivation:true});
  res.clearCookie("access_token",{path:"/"});
  res.setHeader("Cache-Control","no-store");
  const token=jwt.sign({id:user.id,authVersion:user.authVersion},jwtSecret(),{expiresIn:"1h"});
  const safe=await prisma.user.update({where:{id:user.id},data:{lastLoginAt:new Date()},select:safeUserSelect});
  // Bearer session is the existing browser contract; no second persistent cookie session.
  return res.json({token,user:{...safe,canViewSchoolGradebooks:canViewSchoolGradebooks(safe)},mustChangePassword:false});
 }catch{return res.status(503).json({message:"Sign in is temporarily unavailable"});}
};
export const changePassword=async(req:Request,res:Response)=>{
 try{
  const raw=req.body?.changeToken??req.headers.authorization?.split(" ")[1];
  const claims=jwt.verify(raw,jwtSecret()) as {id:number;authVersion?:number;purpose?:string};
  if(claims.purpose&&claims.purpose!=="PASSWORD_CHANGE")return res.status(401).json({message:"Sign in again"});
  validateNewPassword(req.body?.newPassword);
  const user=await prisma.user.findUnique({where:{id:claims.id}});
  if(!user||!user.isActive||user.isArchived||user.authVersion!==(claims.authVersion??0)||typeof req.body?.currentPassword!=="string"||!await verifyPassword(req.body.currentPassword,user.password))return res.status(401).json({message:"Current credentials could not be verified"});
  const password=await hashPassword(req.body.newPassword);
  await prisma.$transaction(async tx=>{
   const updated=await tx.user.updateMany({where:{id:user.id,authVersion:user.authVersion},data:{password,mustChangePassword:false,activatedAt:user.activatedAt??new Date(),authVersion:{increment:1}}});
   if(updated.count!==1)throw new Error("Changed account");
   await tx.accountAccessToken.updateMany({where:{userId:user.id,consumedAt:null},data:{consumedAt:new Date()}});
   await tx.auditLog.create({data:{actorUserId:String(user.id),actorRole:user.role,action:"PASSWORD_CHANGED",entityType:"User",entityId:String(user.id)}});
  });
  res.clearCookie("access_token",{path:"/"});return res.json({message:"Password updated. Sign in again."});
 }catch(error:any){return res.status(error.status??400).json({message:error.status?error.message:"Password change could not be verified. Sign in again."});}
};
