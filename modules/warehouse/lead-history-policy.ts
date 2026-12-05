import {validatePreventiveProfile,type PreventiveProfile} from './preventive-mrp-policy.ts';
import {parseStockDecimal as qty} from './stock-availability-policy.ts';
import {assertReceivableOrder,type OrderEvidence} from './purchase-receipt-policy.ts';
import {draftReceiptMovementKey} from './goods-receipt-policy.ts';
export const LEAD_HISTORY_DAYS=180, LEAD_HISTORY_LIMIT=100, LEAD_HISTORY_MIN=5;
const DAY=86400000;
export type HistoryReceipt={id:string;supplierId:string;status:string;purchaseReceiptCreatedByUserId:string|null;lines:{id:string;itemId:string;batchId:string|null;quantity:{toString():string};batch:{itemId:string;qualityStatus:string;batchNumber:string}|null}[]};
export type HistoryOrder=OrderEvidence & {receipts:HistoryReceipt[]};
export type HistoryMovement={id:string;referenceId:string|null;itemId:string;batchId:string|null;quantity:{toString():string};description:string|null;movementType:string;status:string;sourceLocationId:string|null;destinationLocationId:string|null;postedAt:Date|null};
export type QualityEvidence={entityId:string;createdAt:Date;details:unknown};
const valid=(d:Date|null)=>d instanceof Date&&Number.isFinite(+d);
function record(v:unknown){return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;}
/** Completed purchase cycles only. No inventory or policy mutation. */
export function learnSupplyLeadHistory(profile:PreventiveProfile,orders:readonly HistoryOrder[],movements:readonly HistoryMovement[],quality:readonly QualityEvidence[],now:Date){
 const {tiers}=validatePreventiveProfile(profile);if(!valid(now))throw new Error('Invalid clock');
 const limited=orders.length>LEAD_HISTORY_LIMIT||movements.length>3000||quality.length>3000||orders.some(o=>o.receipts.length>50||o.receipts.some(r=>r.lines.length>30));
 const groups=tiers.map((t,i)=>({maxQuantity:profile.tiers[i].maxQuantity,configuredDays:t.leadDays,days:[] as number[]}));
 let excluded=0,incomplete=0,outside=0,otherLocation=0;
 const ids=new Set<string>(),batches=new Set<string>(),receipts=new Set<string>(),lines=new Set<string>();
 const byReceipt=new Map<string,HistoryMovement[]>(),byBatch=new Map<string,QualityEvidence[]>();
 for(const m of movements){const key=m.referenceId??'';const a=byReceipt.get(key)??[];a.push(m);byReceipt.set(key,a);}
 for(const q of quality){const a=byBatch.get(q.entityId)??[];a.push(q);byBatch.set(q.entityId,a);}
 // Ambiguous identity anywhere in the bounded source invalidates the report.
 let ambiguous=new Set(movements.map(m=>m.id)).size!==movements.length;
 for(const o of orders){if(ids.has(o.requestId))ambiguous=true;ids.add(o.requestId);for(const r of o.receipts){if(receipts.has(r.id))ambiguous=true;receipts.add(r.id);for(const l of r.lines){if(lines.has(l.id)||l.batchId&&batches.has(l.batchId))ambiguous=true;lines.add(l.id);if(l.batchId)batches.add(l.batchId);}}}
 if(!limited&&!ambiguous)for(const o of orders){
  try{
   const ordered=assertReceivableOrder(o);const start=o.decidedAt!;
   if(o.request.itemId!==profile.itemId||o.unit!==profile.unit||+start>+now||+start<+now-LEAD_HISTORY_DAYS*DAY||start<o.request.decidedAt!)throw new Error('order');
   const tier=tiers.findIndex(t=>t.max>=ordered);if(tier<0){outside++;continue;}
   let total=BigInt(0),last=+start;let pending=false,foreign=false;
   for(const r of o.receipts){
    if(r.status!=='POSTED'||r.supplierId!==o.request.supplierId||!r.purchaseReceiptCreatedByUserId||!r.lines.length)throw new Error('receipt');
    const ms=byReceipt.get(r.id)??[];if(ms.length!==r.lines.length)throw new Error('movement count');
    for(const l of r.lines){
     const amount=qty(l.quantity.toString());if(amount<=BigInt(0)||(!['METER','KILOGRAM','GRAM','LITER'].includes(profile.unit)&&amount%BigInt(10000)!==BigInt(0))||l.itemId!==profile.itemId||!l.batchId||l.batch?.itemId!==l.itemId)throw new Error('line');
     const matches=ms.filter(m=>m.description===draftReceiptMovementKey(l.id));const m=matches[0];
     if(matches.length!==1||m.itemId!==l.itemId||m.batchId!==l.batchId||qty(m.quantity.toString())!==amount||m.movementType!=='RECEIPT'||m.status!=='POSTED'||m.sourceLocationId!==null||!m.destinationLocationId||!valid(m.postedAt)||+m.postedAt!<+start||+m.postedAt!>+now)throw new Error('movement');
     if(m.destinationLocationId!==profile.locationId)foreign=true;
     total+=amount;
     if(l.batch.qualityStatus!=='APPROVED'){pending=true;continue;}
     const qs=byBatch.get(l.batchId)??[],q=qs[0],d=record(q?.details);
     if(qs.length!==1||!d||d.decision!=='APPROVED'||d.receiptId!==r.id||d.itemId!==l.itemId||d.batchNumber!==l.batch.batchNumber||d.baseUnit!==profile.unit||d.locationId!==m.destinationLocationId||d.stockStatusFrom!=='QUARANTINE'||d.stockStatusTo!=='AVAILABLE'||typeof d.quantity!=='string'||qty(d.quantity)!==amount||!valid(q.createdAt)||+q.createdAt<+m.postedAt!||+q.createdAt>+now)throw new Error('quality');
     last=Math.max(last,+q.createdAt);
    }
   }
   if(total>ordered)throw new Error('over receipt');
   if(foreign){otherLocation++;continue;}
   if(total!==ordered||pending){incomplete++;continue;}
   groups[tier].days.push(Math.ceil((last-+start)/DAY));
  }catch{excluded++;}
 }
 let previous=0;
 const rows=groups.map(g=>{const values=[...g.days].sort((a,b)=>a-b),n=values.length,p80=n>=LEAD_HISTORY_MIN?values[Math.ceil(.8*n)-1]:null;const suggestion=p80===null?null:Math.max(g.configuredDays,p80,previous);previous=Math.max(previous,g.configuredDays,suggestion??0);return {maxQuantity:g.maxQuantity,configuredDays:g.configuredDays,samples:n,observedDays:values,p80,suggestedDays:suggestion};});
 return {limited,ambiguous,orders:orders.length,excluded,incomplete,outside,otherLocation,rows};
}
