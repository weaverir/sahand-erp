/** Read-only comparison of immutable APS targets with independently verified station output. */
import { ApsError } from './aps-policy.ts';
import { healthOperations } from './aps-health-policy.ts';
import { activeCapacity } from './aps-capacity-policy.ts';
import { parseQuantity } from './execution-policy.ts';

export const DEVIATION_LIMIT=6000;
export const WARNING_MINUTES=24*60;
export type BaselineRow={id:string;workOrderId:string;approvedAt:Date;firstAt:Date;finishAt:Date;evidence:unknown;workOrder:{orderNumber:string;status:string;plannedQuantity:string;plannedEndAt:Date|null}};
export type ProgressKit={id:string;workOrderId:string;sequence:number;targetFinishedPieces:number;status:string;acceptedAt:Date|null;_count?:{stationHandoffs:number;finishedReceipts:number;materialReturns:number}};
export type ProgressHandoff={id:string;kitId:string;routingStepId:string;assignmentId:string;sequence:number;status:string;inputUnit:string;outputUnit:string;input:string;good:string|null;rejected:string|null;acceptedByUserId:string|null;submittedByUserId:string|null;verifiedByUserId:string|null;acceptedAt:Date|null;submittedAt:Date|null;verifiedAt:Date|null;assignment:{machineId:string;operatorUserId:string;sessionId:string;routingStepId:string|null;session:{workOrderId:string}}};
const invalid=():never=>{throw new ApsError('شواهد برنامه یا عملکرد نامعتبر یا بیش از سقف بررسی است؛ گزارش ناقص منتشر نمی‌شود.',409);};
const valid=(d:Date|null):d is Date=>d instanceof Date&&Number.isFinite(+d);
const key=(kit:string,step:string)=>JSON.stringify([kit,step]);
function count(v:unknown){const n=Number(parseQuantity(v,'PIECE',false)/BigInt(10000));if(!Number.isSafeInteger(n)||n>10000)throw new Error('Invalid piece count');return n;}
export function deviationPlans(baselines:readonly BaselineRow[],now:Date){
  if(!valid(now)||new Set(baselines.map(b=>b.id)).size!==baselines.length)return invalid();
  activeCapacity(baselines);
  const seenKits=new Set<string>();
  return baselines.map(b=>{
    const operations=healthOperations(b.evidence,b.workOrderId);
    const raw=b.evidence as {expectedKits?:unknown;plannedQuantity?:unknown;first?:unknown;finish?:unknown};
    const groups=new Map<string,typeof operations>();
    for(const o of operations){const g=groups.get(o.kitId)??[];g.push(o);groups.set(o.kitId,g);}
    let target=0;const sequences=new Set<number>();
    let route:string|null=null;
    for(const [kitId,g] of groups){
      if(seenKits.has(kitId))return invalid();
      seenKits.add(kitId);
      g.sort((a,b)=>a.sequence-b.sequence);
      if(sequences.has(g[0].kitSequence)||g.some((o,i)=>o.sequence!==i+1||o.target!==g[0].target||o.kitSequence!==g[0].kitSequence||(i>0&&o.start<g[i-1].end)))return invalid();
      const signature=JSON.stringify(g.map(o=>o.stepId));
      if(route!==null&&route!==signature)return invalid();
      route=signature;sequences.add(g[0].kitSequence);target+=g[0].target;
    }
    if(!valid(b.approvedAt)||!valid(b.firstAt)||!valid(b.finishAt)||b.approvedAt>b.firstAt||b.approvedAt>now||raw.first!==b.firstAt.toISOString()||raw.finish!==b.finishAt.toISOString()||operations.some(o=>Date.parse(o.start)<+b.firstAt||Date.parse(o.end)>+b.finishAt)||Math.min(...operations.map(o=>Date.parse(o.start)))!==+b.firstAt||Math.max(...operations.map(o=>Date.parse(o.end)))!==+b.finishAt||raw.expectedKits!==groups.size||[...sequences].some(n=>n<1||n>groups.size))return invalid();
    try{if(count(raw.plannedQuantity)!==target)return invalid();}catch{return invalid();}
    let orderChanged=!['RELEASED','IN_PROGRESS','PAUSED','COMPLETED'].includes(b.workOrder.status);
    try{orderChanged ||= count(b.workOrder.plannedQuantity)!==target;}catch{orderChanged=true;}
    if(b.workOrder.plannedEndAt!==null&&!valid(b.workOrder.plannedEndAt))return invalid();
    return {baseline:b,groups,target,orderChanged};
  });
}
export function analyzeDeviation(baselines:readonly BaselineRow[],kits:readonly ProgressKit[],handoffs:readonly ProgressHandoff[],now:Date){
  const plans=deviationPlans(baselines,now);
  const expected=new Set(plans.flatMap(p=>[...p.groups.keys()]));
  if(kits.length>DEVIATION_LIMIT||handoffs.length>DEVIATION_LIMIT||new Set(kits.map(k=>k.id)).size!==kits.length||new Set(handoffs.map(h=>h.id)).size!==handoffs.length||kits.some(k=>!expected.has(k.id))||handoffs.some(h=>!expected.has(h.kitId)))return invalid();
  const kitMap=new Map(kits.map(k=>[k.id,k]));
  const actual=new Map<string,ProgressHandoff[]>();
  const handoffCounts=new Map<string,number>();
  for(const h of handoffs){handoffCounts.set(h.kitId,(handoffCounts.get(h.kitId)??0)+1);const k=key(h.kitId,h.routingStepId);const g=actual.get(k)??[];g.push(h);actual.set(k,g);}
  const extras=new Set<string>();
  const expectedOps=new Set(plans.flatMap(p=>[...p.groups.values()].flatMap(g=>g.map(o=>key(o.kitId,o.stepId)))));
  for(const h of handoffs)if(!expectedOps.has(key(h.kitId,h.routingStepId)))extras.add(h.kitId);
  return {asOf:now.toISOString(),rows:plans.map(({baseline:b,groups,target,orderChanged})=>{
    const events:{at:string;planned:number;actual:number}[]=[];
    const ops=[];const packStates:{kitId:string;sequence:number;target:number;state:'UNSTARTED'|'IN_PROGRESS'|'FINAL_VERIFIED'|'AWAITING_HANDOVER'|'REVIEW';verifiedSteps:number;totalSteps:number;finalGood:number|null;handoffs:number;receipts:number|null;returns:number|null;materialStatus:string|null}[]=[];let plannedDue=0,actualGood=0,actualOnTime=0,verifiedKits=0;
    for(const [kitId,g] of groups){
      const kit=kitMap.get(kitId),last=g[g.length-1];
      const badKit=orderChanged||!kit||kit.workOrderId!==b.workOrderId||kit.sequence!==g[0].kitSequence||kit.targetFinishedPieces!==g[0].target||!['PREPARED','ISSUED','ACCEPTED'].includes(kit.status)||extras.has(kitId);
      const firstOpIndex=ops.length;
      let previousVerified:Date|null=null,previousGood:number|null=null,chain=true,dependencyIncomplete=false;
      if(Date.parse(last.end)<=+now)plannedDue+=last.target;
      events.push({at:last.end,planned:last.target,actual:0});
      for(const o of g){
        const hs=actual.get(key(kitId,o.stepId))??[],h=hs[0];
        let reason:string|null=null,good:number|null=null,verifiedAt:string|null=null,submittedAt:string|null=null;
        let state='FUTURE';
        if(badKit||hs.length>1)reason='KIT_OR_DUPLICATE';
        else if(h){
          const a=h.assignment;
          if(h.sequence!==o.sequence||h.assignmentId!==o.assignmentId||a.machineId!==o.machineId||a.operatorUserId!==o.operatorId||a.sessionId!==o.sessionId||a.routingStepId!==o.stepId||a.session.workOrderId!==b.workOrderId||h.inputUnit!=='PIECE'||h.outputUnit!=='PIECE')reason='IDENTITY';
          else if(h.status==='VERIFIED'){
            try{
              if(!chain||!kit||kit.status!=='ACCEPTED'||!valid(kit.acceptedAt)||!valid(h.acceptedAt)||!valid(h.submittedAt)||!valid(h.verifiedAt)||kit.acceptedAt>h.acceptedAt||h.acceptedAt<b.approvedAt||h.acceptedAt>h.submittedAt||h.submittedAt>h.verifiedAt||h.verifiedAt>now||(previousVerified!==null&&h.acceptedAt<previousVerified)||h.acceptedByUserId!==o.operatorId||h.submittedByUserId!==o.operatorId||!h.verifiedByUserId||h.verifiedByUserId===o.operatorId)throw new Error('Invalid signature');
              const n=count(h.good),rejected=count(h.rejected),input=count(h.input);
              if(n+rejected>input||(previousGood!==null&&input>previousGood))throw new Error('Invalid quantity');
              good=n;verifiedAt=h.verifiedAt.toISOString();submittedAt=h.submittedAt.toISOString();previousVerified=h.verifiedAt;previousGood=n;
            }catch{reason='VERIFICATION';}
          }else if(!['OFFERED','ACCEPTED','SUBMITTED'].includes(h.status)||h.verifiedAt!==null||h.verifiedByUserId!==null)reason='STATUS';
        }
        if(reason)state='REVIEW';
        else if(good!==null)state=good<o.target?'SHORT_OUTPUT':Date.parse(verifiedAt!)>Date.parse(o.end)?'VERIFIED_LATE':'VERIFIED_ON_TIME';
        else if(Date.parse(o.end)<=+now)state='OVERDUE_UNVERIFIED';
        else if(dependencyIncomplete&&Date.parse(o.start)<=+now+WARNING_MINUTES*60000)state='DEPENDENCY_RISK';
        else if(Date.parse(o.start)<=+now)state=h?.status==='SUBMITTED'?'AWAITING_VERIFICATION':'CURRENT_UNVERIFIED';
        else if(h?.status==='SUBMITTED')state='AWAITING_VERIFICATION';
        if(good===null)chain=false;
        if(good===null||good<o.target)dependencyIncomplete=true;
        ops.push({kitId,kitSequence:o.kitSequence,stepId:o.stepId,step:o.step,machine:o.machine,machineId:o.machineId,start:o.start,end:o.end,target:o.target,state,reason,good,verifiedAt,submittedAt,verificationDelayMinutes:verifiedAt===null?null:Math.ceil((Date.parse(verifiedAt)-Date.parse(o.end))/60000)});
        if(o===last&&good!==null&&verifiedAt){actualGood+=good;verifiedKits++;if(Date.parse(verifiedAt)<=Date.parse(o.end))actualOnTime+=good;events.push({at:verifiedAt,planned:0,actual:good});}
      }
      const packOps=ops.slice(firstOpIndex),verifiedSteps=packOps.filter(o=>o.good!==null).length;
      const finalGood=packOps[packOps.length-1].good;
      const handoffCount=handoffCounts.get(kitId)??0,counts=kit?._count;
      const countsValid=!!counts&&[counts.stationHandoffs,counts.finishedReceipts,counts.materialReturns].every(n=>Number.isSafeInteger(n)&&n>=0)&&counts.stationHandoffs===handoffCount;
      let state:typeof packStates[number]['state']='REVIEW';
      if(!badKit&&countsValid&&!packOps.some(o=>o.state==='REVIEW')){
        if(finalGood!==null&&verifiedSteps===g.length)state='FINAL_VERIFIED';
        else if(counts.finishedReceipts||counts.materialReturns)state='REVIEW';
        else if(handoffCount)state='IN_PROGRESS';
        else if(kit?.status==='ISSUED')state='AWAITING_HANDOVER';
        else if(kit?.status==='PREPARED'||(kit?.status==='ACCEPTED'&&valid(kit.acceptedAt)&&kit.acceptedAt<=now))state='UNSTARTED';
      }
      packStates.push({kitId,sequence:g[0].kitSequence,target:g[0].target,state,verifiedSteps,totalSteps:g.length,finalGood,handoffs:handoffCount,receipts:countsValid?counts.finishedReceipts:null,returns:countsValid?counts.materialReturns:null,materialStatus:kit?.status??null});
    }
    // Future points never imply known future actual output; no linear intra-operation assumption.
    const points=new Map<string,{planned:number;actual:number}>();
    for(const e of [...events,{at:now.toISOString(),planned:0,actual:0}]){const v=points.get(e.at)??{planned:0,actual:0};v.planned+=e.planned;v.actual+=e.actual;points.set(e.at,v);}
    let cumulativePlan=0,cumulativeActual=0;
    const timeline=[...points].sort(([a],[b])=>a.localeCompare(b)).map(([at,v])=>{cumulativePlan+=v.planned;cumulativeActual+=v.actual;return {at,planned:cumulativePlan,actual:Date.parse(at)<=+now?cumulativeActual:null};});
    const review=ops.filter(o=>o.state==='REVIEW').length,overdue=ops.filter(o=>o.state==='OVERDUE_UNVERIFIED').length,short=ops.filter(o=>o.state==='SHORT_OUTPUT').length,dependencyRisk=ops.filter(o=>o.state==='DEPENDENCY_RISK').length,late=ops.filter(o=>o.verifiedAt!==null&&Date.parse(o.verifiedAt)>Date.parse(o.end)).length;
    const due=b.workOrder.plannedEndAt?.toISOString()??null;
    return {baselineId:b.id,approvedAt:b.approvedAt.toISOString(),orderId:b.workOrderId,orderNumber:b.workOrder.orderNumber,orderStatus:b.workOrder.status,first:b.firstAt.toISOString(),finish:b.finishAt.toISOString(),due,target,plannedDue,actualGood,actualOnTime,verifiedKits,expectedKits:groups.size,gap:plannedDue-actualGood,review,overdue,short,dependencyRisk,late,orderChanged,packStates,deadlineRisk:actualGood<target&&(due!==null&&Date.parse(due)<=+now+WARNING_MINUTES*60000||Date.parse(b.finishAt.toISOString())<=+now+WARNING_MINUTES*60000),ops,timeline};
  })};
}

/** Current unresolved risks only. No alert for a fully resolved historical delay. */
export function planningAlerts(data:ReturnType<typeof analyzeDeviation>){
  const alerts=data.rows.flatMap(row=>{
    const active=['RELEASED','IN_PROGRESS','PAUSED'].includes(row.orderStatus);
    if(row.orderStatus==='COMPLETED'&&!row.orderChanged)return [];
    const riskOps=row.ops.filter(o=>['REVIEW','SHORT_OUTPUT','OVERDUE_UNVERIFIED','DEPENDENCY_RISK'].includes(o.state));
    const reviewPacks=row.packStates.filter(p=>p.state==='REVIEW');
    if(!riskOps.length&&!reviewPacks.length&&!row.orderChanged&&!row.deadlineRisk&&row.orderStatus!=='PAUSED'&&active)return [];
    const labels=[row.orderChanged?'مغایرت دستور':'',row.orderStatus==='PAUSED'?'دستور متوقف':'',row.overdue?'عملیات گذشته بدون تأیید':'',row.short?'کسری خروجی':'',row.review||reviewPacks.length?'مغایرت شواهد پک':'',row.dependencyRisk?'ریسک پیش‌نیاز':'',row.deadlineRisk?'نزدیک موعد':''].filter(Boolean);
    if(!labels.length)return [];
    const overdue=row.overdue>0||(row.deadlineRisk&&Date.parse(row.finish)<=Date.parse(data.asOf));
    const identity=[row.baselineId,row.orderStatus,Number(row.orderChanged),Number(row.deadlineRisk),Number(overdue),row.actualGood,row.plannedDue,JSON.stringify(riskOps.map(o=>[o.kitId,o.stepId,o.state,o.good,o.reason]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))),JSON.stringify(reviewPacks.map(p=>p.kitId).sort())];
    return [{identity,title:`بازبینی برنامه ${row.orderNumber.slice(0,100)} — ${labels.join('، ')}`,at:new Date(row.approvedAt),urgent:true,overdue}];
  });
  return alerts.sort((a,b)=>Number(b.overdue)-Number(a.overdue)||a.at.getTime()-b.at.getTime()||String(a.identity[0]).localeCompare(String(b.identity[0])));
}
