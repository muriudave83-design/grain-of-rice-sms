import {createHash} from "node:crypto";
import {Request,Response,NextFunction} from "express";
import {prisma} from "../prisma/client";
import {loginIdentifier} from "../services/studentAccount.service";
export async function authThrottle(req:Request,res:Response,next:NextFunction){
 try{
  const address=req.ip??req.socket.remoteAddress??"unknown";
  const identifier=loginIdentifier(req.body);
  const scopes:Array<[string,number]>=[["address:"+address,300]];
  if(identifier)scopes.push(["login:"+address+":"+identifier,10],["account:"+identifier,30]);
  const credential=typeof req.body?.token==="string"?req.body.token:req.body?.changeToken??req.headers.authorization;
  if(typeof credential==="string")scopes.push(["proof:"+credential,10]);
  for(const [input,limit] of scopes){
   const key=createHash("sha256").update(input).digest("hex");
   const rows=await prisma.$queryRaw<Array<{attempts:number}>>`INSERT INTO "AuthThrottle" ("key","attempts","windowStart") VALUES (${key},1,NOW()) ON CONFLICT ("key") DO UPDATE SET "attempts"=CASE WHEN "AuthThrottle"."windowStart" < NOW()-INTERVAL '15 minutes' THEN 1 ELSE "AuthThrottle"."attempts"+1 END,"windowStart"=CASE WHEN "AuthThrottle"."windowStart" < NOW()-INTERVAL '15 minutes' THEN NOW() ELSE "AuthThrottle"."windowStart" END RETURNING "attempts"`;
   if(rows[0].attempts>limit){res.setHeader("Retry-After","900");return res.status(429).json({message:"Too many attempts. Try again later."});}
  }
  return next();
 }catch{return res.status(503).json({message:"Sign-in protection is temporarily unavailable. Try again later."});}
}
