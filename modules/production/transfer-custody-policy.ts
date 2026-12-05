import { UNIT_TYPES, parseQuantity, printQuantity, type Unit } from './execution-policy.ts';
import { reconcileMaterialReport, type MaterialUseLine, type VerifiedMaterialUse } from './station-material-policy.ts';

export type TransferMaterial = { id:string; itemId:string; sku:string; name:string; batch:string; unit:Unit; quantity:string };
type Person = {id:string; name:string};
export type TransferStage = {id:string; stepId:string; sequence:number; status:string; sender:Person; operator:Person; supervisor:Person; acceptedBy:string|null; acceptedAt:Date|null; report:{status:string; reporter:string; reviewer:string|null; reviewedAt:Date|null; lines:MaterialUseLine[]}|null};
type Input = {receiver:Person; issuedAt:Date|null; acceptedAt:Date|null; steps:readonly {id:string;sequence:number}[]; stages:readonly TransferStage[]; materials:readonly TransferMaterial[]; returnState:string|null; receiptState:string|null};
function validDate(value:Date|null):value is Date {return value instanceof Date&&Number.isFinite(+value);}
function person(p:Person){return Boolean(p.id&&p.name.trim());}
function invalid(): never {throw new Error('شواهد تحویل یا مانده مواد این پک ناسازگار است.');}
/** Last documented custody, not real-time location or proof of a physical count.
 * All quantities use the existing signed station material reconciliation. */
export function projectTransferCustody(input:Input){
  const {receiver,steps,stages,materials}=input;
  if(!person(receiver)||!validDate(input.issuedAt)||!validDate(input.acceptedAt)||input.acceptedAt<input.issuedAt||!steps.length||steps.length>30||stages.length>steps.length||!materials.length||materials.length>100||new Set(materials.map(m=>m.id)).size!==materials.length||new Set(stages.map(s=>s.id)).size!==stages.length||new Set(steps.map(s=>s.id)).size!==steps.length||steps.some((s,i)=>!Number.isSafeInteger(s.sequence)||s.sequence<=0||(i>0&&s.sequence<=steps[i-1].sequence)))return invalid();
  for(const m of materials){if(!m.id||!m.itemId||!m.sku||!m.name||!m.batch||!UNIT_TYPES.includes(m.unit))return invalid();parseQuantity(m.quantity,m.unit);}
  let holder=receiver, pending:Person|null=null, confirmedAt=input.acceptedAt, materialAt=input.acceptedAt, verifiedStages=0;
  const uses:VerifiedMaterialUse[]=[];
  const kitLines=materials.map(m=>({id:m.id,itemId:m.itemId,unit:m.unit,quantity:m.quantity}));
  for(const [i,s] of stages.entries()){
    const last=i===stages.length-1;
    if(s.stepId!==steps[i].id||s.sequence!==steps[i].sequence||!person(s.sender)||!person(s.operator)||!person(s.supervisor)||s.sender.id!==holder.id||s.sender.id===s.operator.id||(!i&&s.sender.id!==s.supervisor.id)||!['OFFERED','ACCEPTED','SUBMITTED','VERIFIED'].includes(s.status)||(!last&&s.status!=='VERIFIED'))return invalid();
    if(s.status==='OFFERED'){
      if(!last||s.acceptedBy!==null||s.acceptedAt!==null||s.report!==null)return invalid();
      pending=s.operator;
      continue;
    }
    if(s.acceptedBy!==s.operator.id||!validDate(s.acceptedAt)||s.acceptedAt<confirmedAt||s.acceptedAt<materialAt)return invalid();
    holder=s.operator;confirmedAt=s.acceptedAt;
    if(s.report?.status==='VERIFIED'){
      if(s.status!=='VERIFIED'||s.report.reporter!==s.operator.id||s.report.reviewer!==s.supervisor.id||s.report.reviewer===s.report.reporter||!validDate(s.report.reviewedAt)||s.report.reviewedAt<s.acceptedAt)return invalid();
      const p=reconcileMaterialReport(kitLines,uses,s.report.lines);
      if(!p.balanced)return invalid();
      uses.push(...s.report.lines.map(l=>({kitLineId:l.kitLineId,consumedQuantity:l.consumedQuantity,scrapQuantity:l.scrapQuantity})));
      materialAt=s.report.reviewedAt;verifiedStages++;
    }else if(!last || (s.report && !['SUBMITTED','REJECTED'].includes(s.report.status)))return invalid();
  }
  const lines=materials.map(m=>{
    const allocated=parseQuantity(m.quantity,m.unit),used=uses.filter(u=>u.kitLineId===m.id).reduce((a,u)=>a+parseQuantity(u.consumedQuantity,m.unit,false)+parseQuantity(u.scrapQuantity,m.unit,false),BigInt(0));
    if(used>allocated)return invalid();
    return {id:m.id,sku:m.sku,name:m.name,batch:m.batch,unit:m.unit,allocated:printQuantity(allocated),remaining:printQuantity(allocated-used)};
  });
  return {holder:holder.name,pending:pending?.name??null,confirmedAt:confirmedAt.toISOString(),materialAt:materialAt.toISOString(),verifiedStages,lines,
    // Returns and final receipts have independent physical evidence. Do not label
    // the last production participant as the current holder after a warehouse return.
    returnState:input.returnState,receiptState:input.receiptState};
}
