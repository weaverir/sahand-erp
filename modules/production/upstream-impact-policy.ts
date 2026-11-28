/** Evidence for upstream loss. No production quantity, attendance or stock is mutated. */
import { createHash } from "node:crypto";
import { ID, identifier, limitedText, plainObject, parseQuantity, printQuantity, unit } from "./execution-policy.ts";
import { exactTransfer } from "./routing-policy.ts";
import { DailyTargetError } from "./daily-target-policy.ts";
export const IMPACT_MANAGE="production.performance.upstream.manage";
export const IMPACT_REVIEW="production.performance.upstream.review";
export const IMPACT_MODES=["NO_LOSS","TIME_COVERED","COUNT_LOSS"] as const;
export type ImpactMode=typeof IMPACT_MODES[number];
const z=BigInt(0);
const fail=(message:string,status=409):never=>{throw new DailyTargetError(message,status);};
const date=(x:Date|null)=>x instanceof Date?+x:NaN;
const iso=(x:Date)=>x.toISOString();
export function parseImpactCommand(raw:unknown){
  try{
    const v=plainObject(raw,["action","handoffId","expectedRevision","mode","quantity","downtimeId","note"]);
    const handoffId=identifier(v.handoffId),rev=v.expectedRevision;
    if(typeof rev!=="number"||!Number.isSafeInteger(rev)||rev<0||rev>=1000)throw Error("نسخه نامعتبر است.");
    const note=limitedText(v.note,1000,true);
    if(v.action==="PROPOSE"){
      const mode=IMPACT_MODES.find(x=>x===v.mode);if(!mode)throw Error("نوع اثر نامعتبر است.");
      const quantity=printQuantity(parseQuantity(v.quantity,"PIECE",false));
      const downtimeId=mode==="TIME_COVERED"?identifier(v.downtimeId):null;
      if((mode==="COUNT_LOSS")!==(quantity!=="0")||(mode!=="TIME_COVERED"&&v.downtimeId!==null&&v.downtimeId!==undefined))throw Error("مقدار یا توقف با نوع اثر سازگار نیست.");
      return {action:v.action,handoffId,expectedRevision:rev,note,mode,quantity,downtimeId} as const;
    }
    if((v.action!=="APPROVE"&&v.action!=="REJECT")||rev<1||["mode","quantity","downtimeId"].some(k=>Object.hasOwn(v,k)))throw Error("عملیات نامعتبر است.");
    return {action:v.action,handoffId,expectedRevision:rev,note} as const;
  }catch(e){return fail(e instanceof Error?e.message:"درخواست نامعتبر است.",400);}
}
export type ImpactStage={id:string;kitId:string;sequence:number;status:string;assignmentId:string;routingStepId:string;inputUnit:string;outputUnit:string;inputQuantity:{toString():string};goodQuantity:{toString():string}|null;rejectedQuantity:{toString():string}|null;acceptedAt:Date|null;submittedAt:Date|null;verifiedAt:Date|null;acceptedByUserId:string|null;submittedByUserId:string|null;verifiedByUserId:string|null;
  routingStep:{sequence:number;routingVersionId:string;inputUnit:string|null;outputUnit:string|null;incomingMultiplier:{toString():string}|null};
  kit:{status:string;workOrderId:string;targetFinishedPieces:number;workOrder:{routingVersionId:string|null}};
  assignment:{operatorUserId:string;routingStepId:string|null;session:{workOrderId:string;supervisorUserId:string;startsAt:Date;endsAt:Date}};
  materialReports:{id:string;status:string;reportedByUserId:string;reviewedByUserId:string|null;reviewedAt:Date|null}[];
};
export type ImpactDowntime={id:string;assignmentId:string;status:string;reason:string;startsAt:Date;endsAt:Date;reportedByUserId:string;decidedByUserId:string|null;decidedAt:Date|null};
export type ImpactTarget={id:string;assignmentId:string;revision:number;quantity:{toString():string};operatorUserId:string;outputUnit:string;startsAt:Date;endsAt:Date};
export type ImpactProof={hash:string;handoffId:string;assignmentId:string;targetId:string;operators:string[];sources:{id:string;sequence:number;rejected:string;outputUnit:string}[];maxCount:string;downtimes:{id:string;startsAt:string;endsAt:string}[];verifiedAt:number};
// Only a complete, verified same-kit chain may support a review. Positive count credit requires a conserved 1:1 PIECE chain.
export function buildImpactProof(current:ImpactStage,all:ImpactStage[],target:ImpactTarget,downs:ImpactDowntime[],now:Date):ImpactProof|null{
 try{
  const at=+now,rows=all.filter(x=>x.kitId===current.kitId&&x.sequence<=current.sequence).sort((a,b)=>a.sequence-b.sequence);
  if(!Number.isFinite(at)||current.sequence<2||current.sequence>100||rows.length!==current.sequence||rows.at(-1)?.id!==current.id||new Set(rows.map(x=>x.id)).size!==rows.length||target.assignmentId!==current.assignmentId||target.operatorUserId!==current.assignment.operatorUserId||target.outputUnit!==current.outputUnit||+target.startsAt!==+current.assignment.session.startsAt||+target.endsAt!==+current.assignment.session.endsAt||+target.endsAt>at||!Number.isSafeInteger(target.revision)||target.revision<1)return null;
  const sources:ImpactProof["sources"]=[],snapshot:unknown[]=[],operators=new Set<string>();let max=z,oneToOne=true,priorGood:string|null=null,priorUnit:string|null=null,priorVerified=-Infinity,firstLoss=Infinity;
  for(const [i,h] of rows.entries()){
   const a=h.assignment,s=a.session,r=h.routingStep,m=h.materialReports[0],lo=date(h.acceptedAt),hi=date(h.submittedAt),v=date(h.verifiedAt);
   if(!ID.test(h.id)||h.sequence!==i+1||r.sequence!==h.sequence||h.status!=="VERIFIED"||h.kit.status!=="ACCEPTED"||h.kit.workOrderId!==current.kit.workOrderId||s.workOrderId!==h.kit.workOrderId||r.routingVersionId!==h.kit.workOrder.routingVersionId||a.routingStepId!==h.routingStepId||r.inputUnit!==h.inputUnit||r.outputUnit!==h.outputUnit||!a.operatorUserId||h.acceptedByUserId!==a.operatorUserId||h.submittedByUserId!==a.operatorUserId||h.verifiedByUserId!==s.supervisorUserId||h.verifiedByUserId===a.operatorUserId||![lo,hi,v,+s.startsAt,+s.endsAt].every(Number.isFinite)||lo<+s.startsAt||hi>+s.endsAt||lo<priorVerified||hi<=lo||v<hi||v>at||!m||m.status!=="VERIFIED"||m.reportedByUserId!==a.operatorUserId||m.reviewedByUserId!==s.supervisorUserId||m.reviewedByUserId===a.operatorUserId||!Number.isFinite(date(m.reviewedAt))||date(m.reviewedAt)<hi||date(m.reviewedAt)>at)return null;
   const input=parseQuantity(h.inputQuantity.toString(),unit(h.inputUnit)),good=parseQuantity(h.goodQuantity?.toString(),unit(h.outputUnit)),rejected=parseQuantity(h.rejectedQuantity?.toString(),unit(h.outputUnit),false);
   if(i>0&&(!priorGood||!priorUnit||exactTransfer(priorGood,unit(priorUnit),unit(h.inputUnit),r.incomingMultiplier?.toString()??null)!==printQuantity(input)))return null;
   if(h.inputUnit!=="PIECE"||h.outputUnit!=="PIECE"||r.incomingMultiplier!==null||good+rejected>input||(i<rows.length-1&&good+rejected!==input)||(i===0?printQuantity(input)!==String(h.kit.targetFinishedPieces):printQuantity(input)!==priorGood))oneToOne=false;
   if(i<rows.length-1&&rejected>z){sources.push({id:h.id,sequence:h.sequence,rejected:printQuantity(rejected),outputUnit:h.outputUnit});max+=rejected;firstLoss=Math.min(firstLoss,v); }
   operators.add(a.operatorUserId);priorGood=printQuantity(good);priorUnit=h.outputUnit;priorVerified=Math.max(v,date(m.reviewedAt));
   snapshot.push([h.id,h.sequence,h.assignmentId,h.routingStepId,h.kitId,h.kit.workOrderId,r.routingVersionId,h.inputUnit,printQuantity(input),h.outputUnit,printQuantity(good),printQuantity(rejected),r.incomingMultiplier?.toString()??null,lo,hi,v,a.operatorUserId,s.supervisorUserId,m.id,date(m.reviewedAt)]);
  }
  if(!sources.length)return null;
  const eligibleDowns=downs.filter(d=>d.assignmentId===current.assignmentId&&d.status==="CONFIRMED"&&d.reason==="MATERIAL_SHORTAGE"&&!!d.decidedByUserId&&d.decidedByUserId!==d.reportedByUserId&&d.decidedByUserId!==current.assignment.operatorUserId&&Number.isFinite(date(d.decidedAt))&&+d.startsAt>=Math.max(+target.startsAt,firstLoss)&&+d.endsAt<=+target.endsAt&&+d.startsAt<+d.endsAt&&date(d.decidedAt)>=+d.endsAt&&date(d.decidedAt)<=at).sort((a,b)=>a.id.localeCompare(b.id));
  if(downs.length>100||new Set(downs.map(d=>d.id)).size!==downs.length)return null;
  const hash=createHash("sha256").update(JSON.stringify([snapshot,target.id,target.revision,target.quantity.toString(),target.outputUnit,+target.startsAt,+target.endsAt,eligibleDowns.map(d=>[d.id,+d.startsAt,+d.endsAt,d.reportedByUserId,d.decidedByUserId,date(d.decidedAt)])])).digest("hex");
  return {hash,handoffId:current.id,assignmentId:current.assignmentId,targetId:target.id,operators:[...operators],sources,maxCount:oneToOne?printQuantity(max):"0",downtimes:eligibleDowns.map(d=>({id:d.id,startsAt:iso(d.startsAt),endsAt:iso(d.endsAt)})),verifiedAt:priorVerified};
 }catch{return null;}
}
export type ImpactRecord={handoffId:string;assignmentId:string;targetId:string;sourceHash:string;revision:number;status:string;mode:string;quantity:{toString():string};downtimeId:string|null;proposedByUserId:string;proposedAt:Date;reviewedByUserId:string|null;reviewedAt:Date|null};
export function validImpactChoice(p:ImpactProof,mode:string,quantity:string,downtimeId:string|null){
 try{const q=parseQuantity(quantity,"PIECE",false),max=parseQuantity(p.maxCount,"PIECE",false);return mode==="COUNT_LOSS"?q>z&&q<=max&&downtimeId===null:mode==="NO_LOSS"?q===z&&downtimeId===null:mode==="TIME_COVERED"&&q===z&&p.downtimes.some(d=>d.id===downtimeId);}catch{return false;}
}
export type UpstreamResolution={handoffId:string;assignmentId:string;targetId:string;sources:ImpactProof["sources"];mode:ImpactMode;quantity:string;downtimeId:string|null};
export function approvedImpact(p:ImpactProof,r:ImpactRecord|null,now:Date):UpstreamResolution|null{
 if(!r||r.status!=="APPROVED"||r.handoffId!==p.handoffId||r.assignmentId!==p.assignmentId||r.targetId!==p.targetId||r.sourceHash!==p.hash||!Number.isSafeInteger(r.revision)||r.revision<1||!r.proposedByUserId||!r.reviewedByUserId||r.reviewedByUserId===r.proposedByUserId||p.operators.includes(r.proposedByUserId)||p.operators.includes(r.reviewedByUserId)||!Number.isFinite(date(r.proposedAt))||!Number.isFinite(date(r.reviewedAt))||date(r.proposedAt)<p.verifiedAt||date(r.reviewedAt)<date(r.proposedAt)||date(r.reviewedAt)>+now||!validImpactChoice(p,r.mode,r.quantity.toString(),r.downtimeId))return null;
 return {handoffId:p.handoffId,assignmentId:p.assignmentId,targetId:p.targetId,sources:p.sources,mode:r.mode as ImpactMode,quantity:r.quantity.toString(),downtimeId:r.downtimeId};
}
