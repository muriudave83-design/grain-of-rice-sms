import { randomBytes, createHash } from "node:crypto";
import { hashPassword } from "../utils/password";
export const safeUserSelect = { id:true, name:true, email:true, role:true, isActive:true, isArchived:true, mustChangePassword:true, activatedAt:true } as const;
export const accessError = (message:string,status=400)=>Object.assign(new Error(message),{status});
export function validateNewPassword(value:unknown):asserts value is string {
 if(typeof value!=="string"||value.length<12||Buffer.byteLength(value,"utf8")>72)throw accessError("Use at least 12 characters and at most 72 UTF-8 bytes.");
}
export const tokenHash=(token:string)=>createHash("sha256").update(token).digest("hex");
export async function issueAccountAccess(client:any,userId:number,purpose:"ACTIVATE"|"RESET",actorId:number){
 const token=randomBytes(32).toString("base64url");
 const result=await client.$transaction(async(tx:any)=>{
  const authority=await tx.user.findFirst({where:{id:actorId,role:"ADMIN",isActive:true,isArchived:false},select:{id:true}});
  if(!authority)throw accessError("Administrator authorization required",403);
  const user=await tx.user.findUnique({where:{id:userId}});
  if(!user||!user.isActive||user.isArchived)throw accessError("Active account not found",404);
  if(user.role==="STUDENT")throw accessError("Use Pupil accounts to give this pupil a new password",409);
  if(purpose==="ACTIVATE"&&!user.mustChangePassword)throw accessError("Account is already activated",409);
  await tx.accountAccessToken.updateMany({where:{userId,purpose,consumedAt:null},data:{consumedAt:new Date()}});
  const expiresAt=new Date(Date.now()+30*60*1000);
  await tx.accountAccessToken.create({data:{userId,purpose,tokenHash:tokenHash(token),issuedVersion:user.authVersion,expiresAt}});
  await tx.auditLog.create({data:{actorUserId:String(actorId),actorRole:"ADMIN",action:"PASSWORD_CHANGED",entityType:"AccountAccessInvitation",entityId:String(userId),metadata:{purpose,event:"ISSUED",expiresAt:expiresAt.toISOString()}}});
  return {expiresAt};
 });
 // Only the authenticated administrator sees this one-time delivery link. Never log it.
 return {...result,activationPath:`/account-access#token=${token}`};
}
export async function completeAccountAccess(client:any,token:unknown,password:unknown){
 validateNewPassword(password);
 if(typeof token!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(token))throw accessError("Link is invalid or expired");
 const passwordHash=await hashPassword(password);
 return client.$transaction(async(tx:any)=>{
  const record=await tx.accountAccessToken.findUnique({where:{tokenHash:tokenHash(token)},include:{user:true}});
  if(!record||record.consumedAt||record.expiresAt<=new Date()||!record.user.isActive||record.user.isArchived||record.issuedVersion!==record.user.authVersion)throw accessError("Link is invalid or expired");
  const used=await tx.accountAccessToken.updateMany({where:{id:record.id,consumedAt:null,expiresAt:{gt:new Date()}},data:{consumedAt:new Date()}});
  if(used.count!==1)throw accessError("Link is invalid or expired");
  const updated=await tx.user.updateMany({where:{id:record.userId,authVersion:record.issuedVersion,isActive:true,isArchived:false},data:{password:passwordHash,mustChangePassword:false,activatedAt:record.user.activatedAt??new Date(),authVersion:{increment:1}}});
  if(updated.count!==1)throw accessError("Account changed. Request a new link",409);
  await tx.accountAccessToken.updateMany({where:{userId:record.userId,consumedAt:null},data:{consumedAt:new Date()}});
  await tx.auditLog.create({data:{actorUserId:String(record.userId),actorRole:record.user.role,action:"PASSWORD_CHANGED",entityType:"User",entityId:String(record.userId),metadata:{event:record.purpose}}});
  return {message:"Password saved. Sign in with your new password."};
 });
}
