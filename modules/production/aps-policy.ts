/** Read-only finite-capacity scenario for unstarted, accepted, piece-to-piece kits. */
import type { ApsCapacity } from "./aps-capacity-policy.ts";
import { parseQuantity } from "./execution-policy.ts";
export const APS_VIEW = "production.aps.view";
export class ApsError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 422) { super(message); this.name = "ApsError"; this.statusCode=statusCode; }
}
const MINUTE=60000;
const SCALE=BigInt(10000);
export type Step={id:string;sequence:number;name:string;inputUnit:string|null;outputUnit:string|null;incomingMultiplier:string|null;setupMinutes:string|null;workCenterCode:string|null;qcReady:boolean};
export type Kit={id:string;sequence:number;orderId:string;orderNumber:string;product:string;target:number;status:string;started:boolean;received:boolean;routeValid:boolean;legacyRuns:number;productUnit:string;earliest:Date|null;due:Date|null;steps:readonly Step[]};
export type Slot={id:string;orderId:string;stepId:string;machineId:string;machine:string;operatorId:string;operator:string;sessionId:string;start:Date;end:Date;rate:string;standardId:string;version:number};
export type Rate={id:string;machineId:string;stepId:string;status:string;unit:string;rate:string;version:number;activated:Date|null;creator:string;approver:string|null};
export type DraftLock={kitId:string;stepId:string;assignmentId:string;start:string};
export const DRAFT_LOCK_LIMIT=12;
export function parseDraftLocks(raw:unknown):DraftLock[]{
  const bad=()=>{throw new ApsError("قفل عملیات نامعتبر است؛ حداکثر ۱۲ قفل مجاز است.",400);};
  if(!Array.isArray(raw)||raw.length>DRAFT_LOCK_LIMIT)return bad();
  const keys=new Set<string>();
  const id=(v:unknown):string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{2,128}$/.test(v)?v:bad();
  return raw.map((v:unknown)=>{
    if(!v||typeof v!=='object'||Array.isArray(v))return bad();
    const r=v as Record<string,unknown>;
    if(Object.keys(r).length!==4||Object.keys(r).some(k=>!['kitId','stepId','assignmentId','start'].includes(k)))return bad();
    const {start}=r;
    if(typeof start!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(start)||!Number.isFinite(Date.parse(start))||new Date(start).toISOString()!==start)return bad();
    const lock={kitId:id(r.kitId),stepId:id(r.stepId),assignmentId:id(r.assignmentId),start};
    const key=JSON.stringify([lock.kitId,lock.stepId]);if(keys.has(key))return bad();keys.add(key);return lock;
  });
}
export type Interval={start:Date;end:Date};
export type Allocation={kitId:string;stepId:string;step:string;sequence:number;assignmentId:string;sessionId:string;machineId:string;machine:string;operatorId:string;operator:string;start:string;end:string;minutes:number;productionMinutes:number;setupMinutes:number|null;bufferMinutes:number;standardId:string;version:number;rate:string;target:number};
function validDate(d:Date){return Number.isFinite(d.getTime());}
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
export function parseApsQuery(p:URLSearchParams, now=new Date()){
  if([...p.keys()].some(k=>!["days","buffer","scope"].includes(k)||p.getAll(k).length!==1)||!validDate(now))throw new ApsError("فیلتر نامعتبر است.",400);
  const integer=(key:string,def:number,min:number,max:number)=>{const v=p.get(key);if(v===null)return def;if(!/^(0|[1-9]\d{0,2})$/.test(v)||Number(v)<min||Number(v)>max)throw new ApsError("بازه یا حاشیه زمانی نامعتبر است.",400);return Number(v);};
  const days=integer("days",7,1,14),buffer=integer("buffer",15,0,120);
  const scope=p.get("scope");
  if(scope!==null&&scope!=="orders"&&scope!=="reserved")throw new ApsError("دامنه بررسی نامعتبر است.",400);
  return {days,buffer,now,horizon:new Date(+now+days*86400000),...(scope===null?{}:{scope})};
}
export function activeRate(rows:readonly Rate[],machineId:string,stepId:string,now:Date){
  const candidates=rows.filter(r=>r.machineId===machineId&&r.stepId===stepId&&["ACTIVE","RETIRED"].includes(r.status)&&r.activated&&validDate(r.activated)&&r.activated<=now).sort((a,b)=>+b.activated!-+a.activated!||b.version-a.version);
  const r=candidates[0];
  if(!r||candidates.filter(v=>v.status==="ACTIVE").length!==1||r.status!=="ACTIVE"||r.unit!=="PIECE"||!r.approver||r.creator===r.approver||!Number.isInteger(r.version)||r.version<1||candidates[1]?.activated?.getTime()===r.activated?.getTime())return null;
  try{parseQuantity(r.rate,"METER");}catch{return null;}
  return r;
}
export function approvedWindows(segments:readonly Interval[],start:Date,end:Date){
  if(!validDate(start)||!validDate(end)||start>=end||segments.some(s=>!validDate(s.start)||!validDate(s.end)||s.start>=s.end))return [];
  const rows=segments.map(s=>({start:new Date(Math.max(+s.start,+start)),end:new Date(Math.min(+s.end,+end))})).filter(s=>s.start<s.end).sort((a,b)=>+a.start-+b.start);
  // A duplicate/overlapping HR schedule is ambiguous; adjacent intervals are safe.
  if(rows.some((r,i)=>i>0&&r.start<rows[i-1].end))return [];
  const result:Interval[]=[];
  for(const r of rows){const last=result.at(-1);if(last&&+last.end===+r.start)last.end=r.end;else result.push({...r});}
  return result;
}
export function durationMinutes(target:number,rate:string,setup:string|null,buffer:number){
  if(!Number.isSafeInteger(target)||target<=0||!Number.isInteger(buffer)||buffer<0||buffer>120)throw new ApsError("مقدار یا حاشیه نامعتبر است.");
  const divisor=parseQuantity(rate,"METER");
  const numerator=BigInt(target)*SCALE*BigInt(60);
  const production=(numerator+divisor-BigInt(1))/divisor;
  const setupFixed=setup===null?null:parseQuantity(setup,"METER",false);
  const setupRounded=setupFixed===null?null:(setupFixed+SCALE-BigInt(1))/SCALE;
  const total=production+(setupRounded??BigInt(0))+BigInt(buffer);
  if(total>BigInt(Number.MAX_SAFE_INTEGER))throw new ApsError("مدت بیش از سقف محاسبه است.");
  return {minutes:Number(total),productionMinutes:Number(production),setupMinutes:setupRounded===null?null:Number(setupRounded)};
}
function routeReason(k:Kit,verified?:ReadonlySet<string>,forecastWaiting=false){
  if(k.received)return "RECEIVED";
  if(k.started)return "WIP";
  if(k.status!=="ACCEPTED"&&!(k.status==="PREPARED"&&verified?.has(k.id))&&!(k.status==="WAITING_MATERIALS"&&forecastWaiting))return k.status==="PREPARED"&&verified!==undefined?"RESERVATION_UNVERIFIED":"MATERIAL_NOT_ACCEPTED";
  if(k.legacyRuns!==0)return "LEGACY_RUN";
  if(!k.routeValid||k.productUnit!=="PIECE"||!k.steps.length||k.steps.length>30||k.steps.some((s,i)=>s.sequence!==i+1||s.inputUnit!=="PIECE"||s.outputUnit!=="PIECE"||s.incomingMultiplier!==null||!s.workCenterCode||!s.qcReady)||new Set(k.steps.map(s=>s.id)).size!==k.steps.length)return "UNSUPPORTED_ROUTE";
  if(!Number.isSafeInteger(k.target)||k.target<=0||k.earliest&&!validDate(k.earliest)||k.due&&!validDate(k.due))return "INVALID_TARGET";
  return null;
}
export function planKits(kits:readonly Kit[],slots:readonly Slot[],now:Date,horizon:Date,buffer:number,verified?:ReadonlySet<string>,capacity?:ApsCapacity,priorityOrderIds?:readonly string[],draftLocks?:readonly DraftLock[]){
  return planKitsInternal(kits,slots,now,horizon,buffer,verified,capacity,priorityOrderIds,draftLocks);
}
/** Separate hypothetical mode: actual kit status is never changed; no locks or approval evidence. */
export function planHypotheticalSupply(kits:readonly Kit[],slots:readonly Slot[],now:Date,horizon:Date,buffer:number,verified:ReadonlySet<string>,capacity:ApsCapacity,ready:ReadonlyMap<string,Date>){
  if([...ready].some(([id,date])=>!kits.some(k=>k.id===id&&k.status==="WAITING_MATERIALS")||!validDate(date)))throw new ApsError("شواهد فرضی تأمین نامعتبر است.");
  return planKitsInternal(kits,slots,now,horizon,buffer,verified,capacity,undefined,undefined,ready);
}
function planKitsInternal(kits:readonly Kit[],slots:readonly Slot[],now:Date,horizon:Date,buffer:number,verified?:ReadonlySet<string>,capacity?:ApsCapacity,priorityOrderIds?:readonly string[],draftLocks?:readonly DraftLock[],forecastReady?:ReadonlyMap<string,Date>){
  if(!validDate(now)||!validDate(horizon)||now>=horizon||!Number.isInteger(buffer)||buffer<0||buffer>120||new Set(kits.map(k=>k.id)).size!==kits.length)throw new ApsError("شواهد برنامه‌ریزی نامعتبر است.");
  if(slots.some(s=>!validDate(s.start)||!validDate(s.end)||s.start>=s.end))throw new ApsError("بازه تخصیص نامعتبر است.");
  const wip=new Set(kits.filter(k=>k.started&&!k.received).map(k=>k.orderId));
  const rank=new Map((priorityOrderIds??[]).map((id,i)=>[id,i]));
  if(rank.size!==(priorityOrderIds?.length??0)||rank.size>200||[...rank.keys()].some(id=>!kits.some(k=>k.orderId===id)))throw new ApsError("اولویت دستور نامعتبر است.",400);
  const ordered=kits.slice().sort((a,b)=>(rank.get(a.orderId)??201)-(rank.get(b.orderId)??201)||(a.due?+a.due:Infinity)-(b.due?+b.due:Infinity)||cmp(a.orderNumber,b.orderNumber)||a.sequence-b.sequence||cmp(a.id,b.id));
  const committed:Allocation[]=[];
  type ResourceInterval=Pick<Allocation,"start"|"end">;
  const byStep=new Map<string,Slot[]>(),byMachine=new Map<string,ResourceInterval[]>(),byOperator=new Map<string,ResourceInterval[]>();
  const add=<T>(m:Map<string,T[]>,key:string,value:T)=>{const rows=m.get(key);if(rows)rows.push(value);else m.set(key,[value]);};
  for(const op of capacity?.intervals??[]){add(byMachine,op.machineId,op);add(byOperator,op.operatorId,op);}
  for(const slot of slots)add(byStep,JSON.stringify([slot.orderId,slot.stepId]),slot);
  // Reserve every exact lock first, including low-priority kits. Unlocked work
  // must fit around these intervals, not displace them. Nothing is persisted.
  const locks=new Map<string,Allocation>();
  const lockKey=(kitId:string,stepId:string)=>JSON.stringify([kitId,stepId]);
  const conflict=(a:ResourceInterval,b:ResourceInterval)=>a.start<b.end&&b.start<a.end;
  const infeasible=()=>{throw new ApsError("قفل عملیات با شواهد فعلی، ترتیب مسیر یا منابع سازگار نیست؛ زمان یا تخصیص را اصلاح کنید.",409);};
  for(const lock of parseDraftLocks(draftLocks??[])){
    const kit=kits.find(k=>k.id===lock.kitId),step=kit?.steps.find(s=>s.id===lock.stepId);
    if(!kit||!step||capacity?.orderIds.has(kit.orderId)||routeReason(kit,verified)||wip.has(kit.orderId))return infeasible();
    const start=Date.parse(lock.start);
    if(start<+now||start<(kit.earliest?+kit.earliest:+now))return infeasible();
    const candidates=(byStep.get(JSON.stringify([kit.orderId,step.id]))??[]).filter(s=>s.id===lock.assignmentId&&+s.start<=start&&+s.end>start);
    if(candidates.length!==1)return infeasible();
    const slot=candidates[0];let duration:ReturnType<typeof durationMinutes>;
    try{duration=durationMinutes(kit.target,slot.rate,step.setupMinutes,buffer);}catch{return infeasible();}
    const end=start+duration.minutes*MINUTE;
    if(end>Math.min(+slot.end,+horizon))return infeasible();
    const op:Allocation={kitId:kit.id,stepId:step.id,step:step.name,sequence:step.sequence,assignmentId:slot.id,sessionId:slot.sessionId,machineId:slot.machineId,machine:slot.machine,operatorId:slot.operatorId,operator:slot.operator,start:lock.start,end:new Date(end).toISOString(),...duration,bufferMinutes:buffer,standardId:slot.standardId,version:slot.version,rate:slot.rate,target:kit.target};
    if([...(byMachine.get(op.machineId)??[]),...(byOperator.get(op.operatorId)??[])].some(r=>conflict(op,r)))return infeasible();
    locks.set(lockKey(kit.id,step.id),op);add(byMachine,op.machineId,op);add(byOperator,op.operatorId,op);
  }
  const results=ordered.map(k=>{
    const base={id:k.id,sequence:k.sequence,orderId:k.orderId,orderNumber:k.orderNumber,product:k.product,target:k.target,status:k.status,due:k.due&&validDate(k.due)?k.due.toISOString():null};
    const reason=(capacity?.orderIds.has(k.orderId)?"APPROVED_BASELINE":null)??routeReason(k,verified,forecastReady?.has(k.id)===true)??(wip.has(k.orderId)?"ORDER_WIP":null);
    if(reason)return {...base,reason,blockedStep:null,finish:null,late:null,operations:[] as Allocation[]};
    const tentative:Allocation[]=[];let cursor=Math.max(+now,k.earliest?+k.earliest:+now,forecastReady?.has(k.id)?+forecastReady.get(k.id)!:+now);
    for(const step of k.steps){
      const fixed=locks.get(lockKey(k.id,step.id));
      if(fixed){if(Date.parse(fixed.start)<cursor)return infeasible();tentative.push(fixed);cursor=Date.parse(fixed.end);continue;}
      const options:Allocation[]=[];
      for(const slot of byStep.get(JSON.stringify([k.orderId,step.id]))??[]){
        let duration:ReturnType<typeof durationMinutes>;
        try{duration=durationMinutes(k.target,slot.rate,step.setupMinutes,buffer);}catch{continue;}
        if(duration.minutes>(+horizon-+now)/MINUTE)continue;
        let start=Math.max(cursor,+slot.start,+now);const endLimit=Math.min(+slot.end,+horizon),length=duration.minutes*MINUTE;
        // Keep a single operator sequential in the scenario, even when actual allocation permits multiple machines.
        const conflicts=[...(byMachine.get(slot.machineId)??[]),...(byOperator.get(slot.operatorId)??[])].sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));
        for(const other of conflicts){if(Date.parse(other.end)<=start)continue;if(start+length<=Date.parse(other.start))break;start=Math.max(start,Date.parse(other.end));}
        if(start+length>endLimit)continue;
        options.push({kitId:k.id,stepId:step.id,step:step.name,sequence:step.sequence,assignmentId:slot.id,sessionId:slot.sessionId,machineId:slot.machineId,machine:slot.machine,operatorId:slot.operatorId,operator:slot.operator,start:new Date(start).toISOString(),end:new Date(start+length).toISOString(),...duration,bufferMinutes:buffer,standardId:slot.standardId,version:slot.version,rate:slot.rate,target:k.target});
      }
      options.sort((a,b)=>cmp(a.end,b.end)||cmp(a.start,b.start)||cmp(a.machineId,b.machineId)||cmp(a.assignmentId,b.assignmentId));
      if(!options.length)return {...base,reason:"NO_SLOT",blockedStep:step.name,finish:null,late:null,operations:[] as Allocation[]};
      tentative.push(options[0]);cursor=Date.parse(options[0].end);
    }
    committed.push(...tentative);
    for(const o of tentative){if(!locks.has(lockKey(o.kitId,o.stepId))){add(byMachine,o.machineId,o);add(byOperator,o.operatorId,o);}}
    return {...base,reason:null,blockedStep:null,finish:new Date(cursor).toISOString(),late:k.due?cursor>+k.due:null,operations:tentative};
  });
  if([...locks.values()].some(o=>!committed.includes(o)))return infeasible();
  return {kits:results,operations:committed.slice().sort((a,b)=>cmp(a.start,b.start)||cmp(a.machineId,b.machineId)||cmp(a.kitId,b.kitId)),planned:results.filter(k=>!k.reason).length,blocked:results.filter(k=>!!k.reason&&k.reason!=="WIP"&&k.reason!=="RECEIVED").length};
}
