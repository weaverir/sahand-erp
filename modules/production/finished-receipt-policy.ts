import { KIT_QR_PATTERN, identifier, limitedText, plainObject, parseQuantity, printQuantity, type Unit } from "./execution-policy.ts";
import { exactTransfer } from "./routing-policy.ts";
import { evaluateMaterialVariance, type VarianceInput } from "./material-variance-policy.ts";
import { assertQualityRelease } from "./quality-inspection-policy.ts";

export const FINISHED_REQUEST="production.finished_receipt.request";
export const FINISHED_RECEIVE="production.finished_receipt.receive";
export const FINISHED_QUALITY="production.finished_receipt.quality";
export class FinishedReceiptError extends Error {
  readonly statusCode:number;
  constructor(message:string,statusCode=409){super(message);this.name="FinishedReceiptError";this.statusCode=statusCode;}
}
export function fail(message:string,status=409):never{throw new FinishedReceiptError(message,status);}
export function checked<T>(fn:()=>T):T{try{return fn();}catch(e){if(e instanceof FinishedReceiptError)throw e;return fail(e instanceof Error?e.message:"شواهد نامعتبر است.");}}
export function parseFinishedQr(value:unknown){if(typeof value!=="string"||!KIT_QR_PATTERN.test(value))fail("QR اصلی پک معتبر لازم است.",400);return value;}
export function parseFinishedAction(raw:unknown){
  try{
    const v=plainObject(raw,["action","qrCode","locationId","receiptId","quantity","note"]);
    const qrCode=parseFinishedQr(v.qrCode),note=limitedText(v.note,1000,true);
    if(v.action==="REQUEST"){
      if(v.receiptId!==undefined||v.quantity!==undefined)fail("فیلد اضافی درخواست.",400);
      return {action:v.action,qrCode,note,locationId:identifier(v.locationId)} as const;
    }
    if(v.locationId!==undefined)fail("تغییر مقصد سند مجاز نیست.",400);
    const receiptId=identifier(v.receiptId);
    if(v.action==="REJECT_REQUEST"||v.action==="REJECT_QUALITY"){
      if(v.quantity!==undefined)fail("فیلد اضافی رد سند.",400);
      return {action:v.action,qrCode,note,receiptId} as const;
    }
    if(v.action!=="RECEIVE"&&v.action!=="APPROVE_QUALITY")fail("عملیات نامعتبر است.",400);
    return {action:v.action,qrCode,note,receiptId,quantity:printQuantity(parseQuantity(v.quantity,"PIECE"))} as const;
  }catch(e){if(e instanceof FinishedReceiptError)throw e;return fail(e instanceof Error?e.message:"درخواست نامعتبر است.",400);}
}
type Evidence={
  material:VarianceInput; orderStatus:string; routeStatus:string; itemType:string; itemActive:boolean; legacyRuns:number;
  steps:{id:string;sequence:number;inputUnit:Unit|null;outputUnit:Unit|null;incomingMultiplier:string|null;required:boolean;planExists:boolean}[];
  stages:{id:string;inputUnit:Unit;inputQuantity:string;outputUnit:Unit;good:string;rejected:string;operator:string;supervisor:string;verifier:string|null;sender:string;matchesOrder:boolean;signed:boolean;inspection:{released:boolean;inspectorUserId:string;proposedGood:string;proposedRejected:string;planStepId:string}|null}[];
};
export function assertFinishedEvidence(e:Evidence){return checked(()=>{
  if(!["RELEASED","IN_PROGRESS","COMPLETED"].includes(e.orderStatus)||!["APPROVED","OBSOLETE"].includes(e.routeStatus)||e.itemType!=="FINISHED_GOOD"||!e.itemActive||e.material.productUnit!=="PIECE"||e.legacyRuns!==0)fail("فقط محصول نهایی عددی، دستور معتبر و بدون گردش قدیمی ProductionRun مجاز است.");
  const m=evaluateMaterialVariance(e.material);
  if(!m.complete||m.goodPieces===null||m.rows.some(r=>r.notReturned!=="0"))fail("زنجیره مصرف کامل و دریافت تمام مانده مواد لازم است.");
  if(!e.steps.length||e.steps.length!==e.stages.length||e.steps.length!==m.totalStages)fail("مسیر نهایی کامل نیست.");
  const actors=new Set<string>();
  for(let i=0;i<e.steps.length;i++){
    const s=e.steps[i],h=e.stages[i],source=e.material.stages[i];
    if(!s.inputUnit||!s.outputUnit||s.id!==source.routingStepId||h.id!==source.id||s.sequence!==i+1||!h.matchesOrder||!h.signed||!h.verifier||h.inputUnit!==s.inputUnit||h.outputUnit!==s.outputUnit)fail("مسیر نسخه‌دار، تخصیص یا امضای ایستگاه معتبر نیست.");
    if(i===0&&h.inputUnit==="PIECE"&&parseQuantity(h.inputQuantity,"PIECE")!==BigInt(e.material.targetFinishedPieces)*BigInt(10000))fail("ورودی اولیه با هدف پک برابر نیست.");
    if(i>0){const prev=e.stages[i-1];if(exactTransfer(prev.good,prev.outputUnit,h.inputUnit,s.incomingMultiplier)!==printQuantity(parseQuantity(h.inputQuantity,h.inputUnit)))fail("تبدیل ورودی و خروجی مراحل مغایرت دارد.");}
    if(h.inputUnit===h.outputUnit&&parseQuantity(h.good,h.outputUnit)+parseQuantity(h.rejected,h.outputUnit,false)>parseQuantity(h.inputQuantity,h.inputUnit))fail("خروجی بیش از ورودی است.");
    if((s.required&&!s.planExists)||(h.inspection&&(!s.planExists||h.inspection.planStepId!==s.id||[h.operator,h.supervisor,h.sender,h.verifier].includes(h.inspection.inspectorUserId))))fail("شواهد مستقل کیفیت معتبر نیست.");
    assertQualityRelease(s.required,h.inspection,{goodQuantity:h.good,rejectedQuantity:h.rejected},h.verifier,h.outputUnit);
    [h.operator,h.supervisor,h.sender,h.verifier,h.inspection?.inspectorUserId].forEach(a=>{if(a)actors.add(a);});
  }
  const last=e.stages[e.stages.length-1];
  if(last.verifier!==last.supervisor||last.outputUnit!=="PIECE"||printQuantity(parseQuantity(last.good,"PIECE"))!==m.goodPieces)fail("تأیید نهایی مسئول شیفت یا مقدار خروجی معتبر نیست.");
  return {quantity:m.goodPieces,finalId:last.id,operator:last.operator,productionActors:[...actors]};
});}
export function assertIndependent(actor:string,excluded:readonly (string|null)[]){if(excluded.includes(actor))fail("تأیید باید توسط شخص مستقل انجام شود.",403);}
export function assertExactCount(expected:string,actual:string){if(parseQuantity(expected,"PIECE")!==parseQuantity(actual,"PIECE"))fail("شمارش واقعی با مقدار نهایی برابر نیست؛ هیچ موجودی ثبت نشد.");}
export function assertQuarantine(input:{itemId:string;batchId:string;locationId:string;receiptId:string;quantity:string;batchItemId:string;batchStatus:string;reservations:number;otherSources:number;balances:{id:string;itemId:string;batchId:string|null;locationId:string;status:string;quantity:string}[];movements:{itemId:string;batchId:string|null;destinationLocationId:string|null;sourceLocationId:string|null;referenceId:string|null;referenceType:string|null;movementType:string;status:string;postedAt:Date|null;quantity:string}[]}){
  const b=input.balances[0],m=input.movements[0];
  if(input.batchItemId!==input.itemId||input.batchStatus!=="PENDING"||input.reservations!==0||input.otherSources!==0||input.balances.length!==1||input.movements.length!==1||!b||!m||b.itemId!==input.itemId||b.batchId!==input.batchId||b.locationId!==input.locationId||b.status!=="QUARANTINE"||m.itemId!==input.itemId||m.batchId!==input.batchId||m.destinationLocationId!==input.locationId||m.sourceLocationId!==null||m.referenceId!==input.receiptId||m.referenceType!=="ProductionFinishedReceipt"||m.movementType!=="PRODUCTION_OUTPUT"||m.status!=="POSTED"||!m.postedAt)fail("موجودی قرنطینه و سند خروجی یکتا و معتبر نیستند.");
  assertExactCount(input.quantity,b.quantity);assertExactCount(input.quantity,m.quantity);return b.id;
}
