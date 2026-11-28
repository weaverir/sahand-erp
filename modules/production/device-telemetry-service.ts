import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { TELEMETRY_VIEW, TELEMETRY_CONFIGURE, TelemetryError, parseTelemetryConfig, parseTelemetry, parseBearer, readingDecision, connectionState } from "./device-telemetry-policy";
const VIEW="production.work_order.view";
function fail(message:string,statusCode=409):never{throw new TelemetryError(message,statusCode);}
const digest=(value:string)=>createHash("sha256").update(value,"utf8").digest("hex");
async function allowed(tx:Prisma.TransactionClient,actor:string,permission:string){const grant=await checkPermission({userId:actor,permission},tx);return grant.allowed&&grant.scopes.includes("ALL");}
async function requireGrant(tx:Prisma.TransactionClient,actor:string,permission:string){if(!await allowed(tx,actor,permission))fail("مجوز سراسری لازم است.",403);}
async function serializable<T>(action:(tx:Prisma.TransactionClient)=>Promise<T>):Promise<T>{
  for(let i=0;i<3;i++){try{return await prisma.$transaction(action,{isolationLevel:"Serializable",timeout:10000});}catch(e){const code=e&&typeof e==="object"&&"code" in e?e.code:null;if(code==="P2034"&&i<2)continue;if(code==="P2034"||code==="P2002")fail("تغییر هم‌زمان؛ دوباره بررسی کنید.");throw e;}}
  return fail("عملیات انجام نشد.");
}
const empty={lastSequence:null,observedAt:null,receivedAt:null,state:null,counter:null};
export async function configureTelemetry(actor:string,raw:unknown){
  const input=parseTelemetryConfig(raw);
  return serializable(async tx=>{
    await requireGrant(tx,actor,VIEW);await requireGrant(tx,actor,TELEMETRY_VIEW);await requireGrant(tx,actor,TELEMETRY_CONFIGURE);
    const machine=await tx.productionMachine.findUnique({where:{id:input.machineId},select:{id:true}});
    if(!machine)fail("دستگاه پیدا نشد.",404);
    const old=await tx.productionDeviceTelemetry.findUnique({where:{machineId:machine.id},select:{revision:true,enabled:true}});
    if((old?.revision??0)!==input.expectedRevision)fail("نسخه اتصال تغییر کرده است.");
    if(input.action==="REVOKE"&&!old?.enabled)fail("اتصال فعال نیست.");
    if(input.expectedRevision>=2147483646||(input.action==="ISSUE"&&input.expectedRevision>=2147483645))fail("سقف نسخه اتصال پر شده است.");
    const token=input.action==="ISSUE"?randomBytes(32).toString("hex"):null;
    const revision=input.expectedRevision+1;
    const data={revision,enabled:token!==null,tokenHash:token?digest(token):null,...empty};
    if(old){const changed=await tx.productionDeviceTelemetry.updateMany({where:{machineId:machine.id,revision:old.revision},data});if(changed.count!==1)fail("نسخه اتصال تغییر کرده است.");}
    else await tx.productionDeviceTelemetry.create({data:{machineId:machine.id,...data}});
    await tx.auditLog.create({data:{actorUserId:actor,entityType:"ProductionDeviceTelemetry",entityId:machine.id,action:`DEVICE_TELEMETRY_${input.action}`,details:{revision,note:input.note,enabled:data.enabled}}});
    // Plaintext token is returned only to the authorized configuration response.
    return {machineId:machine.id,revision,enabled:data.enabled,token};
  });
}
export async function ingestTelemetry(authorization:string|null,raw:unknown){
  const token=parseBearer(authorization);const input=parseTelemetry(raw);const hash=digest(token);
  return serializable(async tx=>{
    const row=await tx.productionDeviceTelemetry.findUnique({where:{machineId:input.machineId}});
    if(!row?.enabled||!row.tokenHash||!(/^[a-f0-9]{64}$/.test(row.tokenHash))||!timingSafeEqual(Buffer.from(hash,"hex"),Buffer.from(row.tokenHash,"hex")))fail("احراز هویت دستگاه ناموفق بود.",401);
    const now=new Date();
    const decision=readingDecision(row,input,now);
    if(decision==="DUPLICATE")return {sequence:input.sequence,duplicate:true};
    const changed=await tx.productionDeviceTelemetry.updateMany({where:{machineId:input.machineId,revision:row.revision,enabled:true,lastSequence:row.lastSequence},data:{lastSequence:input.sequence,observedAt:input.observedAt,receivedAt:now,state:input.state,counter:input.counter}});
    if(changed.count!==1)fail("اتصال یا نمونه تغییر کرده است.");
    return {sequence:input.sequence,duplicate:false};
  });
}
const publicSelect={revision:true,enabled:true,lastSequence:true,state:true,counter:true,observedAt:true,receivedAt:true} as const;
export async function readDeviceTelemetry(actor:string){
  return prisma.$transaction(async tx=>{
    await requireGrant(tx,actor,VIEW);await requireGrant(tx,actor,TELEMETRY_VIEW);
    const configure=await allowed(tx,actor,TELEMETRY_CONFIGURE);
    const machines=await tx.productionMachine.findMany({take:251,orderBy:{code:"asc"},select:{id:true,code:true,name:true,status:true,deviceTelemetry:{select:publicSelect}}});
    if(machines.length>250)fail("بیش از ۲۵۰ دستگاه؛ صفحه‌بندی لازم است.",422);
    const now=new Date();
    return {configure,asOf:now.toISOString(),machines:machines.map(({deviceTelemetry,...machine})=>({...machine,connection:connectionState(deviceTelemetry,now),revision:deviceTelemetry?.revision??0,enabled:deviceTelemetry?.enabled??false,state:deviceTelemetry?.state??null,counter:deviceTelemetry?.counter??null,sequence:deviceTelemetry?.lastSequence??null,observedAt:deviceTelemetry?.observedAt?.toISOString()??null,receivedAt:deviceTelemetry?.receivedAt?.toISOString()??null}))};
  },{isolationLevel:"RepeatableRead",timeout:10000});
}
