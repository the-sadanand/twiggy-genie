import dotenv from "dotenv";
dotenv.config({path:"../../.env"});
import Fastify from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import {
 EvalTokenRequest,
 LoginRequest,
 ProfileSchema,
 SignupRequest
} from "@twiggy/contracts";
import * as commerce from "@twiggy/commerce";
import { z } from "zod";
import { runAgent } from "./agent.js";

const app=Fastify({logger:true,bodyLimit:64*1024});
await app.register(cors,{origin:(process.env.WEB_ORIGIN??"http://localhost:3000").split(",")});
await app.register(rateLimit,{max:120,timeWindow:"1 minute"});
const bearer=(header:string)=>/^Bearer\s+(.+)$/i.exec(header)?.[1]??"";
const profileView=(profile:Awaited<ReturnType<typeof commerce.getProfile>>)=>({
 diet:profile.diet,
 allergens:profile.allergens,
 city:profile.city,
 budget:profile.budget,
 address:profile.address,
 lat:profile.lat,
 lng:profile.lng
});

app.get("/health",async()=>({ok:true,service:"twiggy-api"}));
app.post("/api/eval/token",{config:{rateLimit:{max:Number(process.env.EVAL_TOKEN_RATE_LIMIT??60),timeWindow:"1 minute"}}},async(req,reply)=>{
 const parsed=EvalTokenRequest.safeParse(req.body);
 if(!parsed.success)return reply.code(400).send({error:"INVALID_PROFILE",details:parsed.error.flatten()});
 try{return reply.send({token:await commerce.issueEvalToken(parsed.data)});}
 catch(error){req.log.error(error);return reply.code(500).send({error:"TOKEN_ISSUE_FAILED"});}
});
app.post("/api/signup",async(req,reply)=>{
 const parsed=SignupRequest.safeParse(req.body);
 if(!parsed.success)return reply.code(400).send({error:"INVALID_SIGNUP",details:parsed.error.flatten()});
 try{
  const {email,password,profile}=parsed.data;
  return reply.code(201).send({token:await commerce.registerUser(email,password,profile)});
 }catch(error){
  if(error instanceof Error&&error.message==="EMAIL_ALREADY_REGISTERED")return reply.code(409).send({error:error.message});
  req.log.error(error);
  return reply.code(500).send({error:"SIGNUP_FAILED"});
 }
});
app.post("/api/login",async(req,reply)=>{
 const parsed=LoginRequest.safeParse(req.body);
 if(!parsed.success)return reply.code(400).send({error:"INVALID_CREDENTIALS"});
 try{return reply.send({token:await commerce.loginUser(parsed.data.email,parsed.data.password)});}
 catch(error){
  if(error instanceof Error&&error.message==="INVALID_CREDENTIALS")return reply.code(401).send({error:"INVALID_CREDENTIALS"});
  req.log.error(error);
  return reply.code(500).send({error:"LOGIN_FAILED"});
 }
});
app.get("/api/profile",async(req,reply)=>{
 const uid=await commerce.authenticate(bearer(req.headers.authorization??""));
 if(!uid)return reply.code(401).send({error:"UNAUTHORIZED"});
 try{return reply.send(profileView(await commerce.getProfile(uid)));}
 catch(error){req.log.error(error);return reply.code(500).send({error:"PROFILE_READ_FAILED"});}
});
app.put("/api/profile",async(req,reply)=>{
 const uid=await commerce.authenticate(bearer(req.headers.authorization??""));
 if(!uid)return reply.code(401).send({error:"UNAUTHORIZED"});
 const parsed=ProfileSchema.safeParse(req.body);
 if(!parsed.success)return reply.code(400).send({error:"INVALID_PROFILE",details:parsed.error.flatten()});
 try{return reply.send(profileView(await commerce.updateProfile(uid,parsed.data)));}
 catch(error){req.log.error(error);return reply.code(500).send({error:"PROFILE_UPDATE_FAILED"});}
});
app.get("/api/cart",async(req,reply)=>{
 const uid=await commerce.authenticate(bearer(req.headers.authorization??""));
 if(!uid)return reply.code(401).send({error:"UNAUTHORIZED"});
 try{return reply.send(await commerce.viewCart(uid));}
 catch(error){req.log.error(error);return reply.code(500).send({error:"CART_READ_FAILED"});}
});
app.post("/api/chat",async(req,reply)=>{
 const uid=await commerce.authenticate(bearer(req.headers.authorization??""));
 if(!uid)return reply.code(401).send({error:"UNAUTHORIZED"});
 const body=z.object({
  messages:z.array(z.object({role:z.enum(["user","assistant"]),content:z.string().max(8000)}).strict()).min(1).max(30)
 }).strict().safeParse(req.body);
 if(!body.success)return reply.code(400).send({error:"INVALID_MESSAGES"});
 if(req.headers.accept?.includes("text/event-stream")){
  reply.hijack();
  reply.raw.writeHead(200,{"content-type":"text/event-stream; charset=utf-8","cache-control":"no-cache, no-transform","connection":"keep-alive"});
  const send=(event:Record<string,unknown>)=>{if(!reply.raw.destroyed)reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);};
  try{
   const result=await runAgent(uid,body.data.messages,trace=>send({type:"tool",...trace}));
   send({type:"final",...result});
  }catch(error){
   req.log.error(error);
   send({type:"error",message:"The assistant provider is unavailable or returned an invalid response."});
  }finally{reply.raw.end();}
  return reply;
 }
 try{return reply.send(await runAgent(uid,body.data.messages));}
 catch(error){req.log.error(error);return reply.code(502).send({error:"AGENT_PROVIDER_ERROR",message:"The assistant provider is unavailable or returned an invalid response."});}
});

await app.listen({host:"0.0.0.0",port:Number(process.env.API_PORT??process.env.PORT??4000)});
