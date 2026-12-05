/** Recorded APS start dates are planning evidence, not stock, execution or a delivery promise. */
import { activeCapacity } from '../production/aps-capacity-policy.ts';
import { baselineDetails } from '../production/aps-baseline-policy.ts';
import { tehranDay, validDay } from './supply-forecast-policy.ts';
import type { SupplyOrder } from './production-supply-progress-policy.ts';
export type TimingBaseline={workOrderId:string;evidence:unknown;firstAt:Date;finishAt:Date;revokedAt:Date|null};
export type TimingOrder=Pick<SupplyOrder,'id'|'orderNumber'|'quantity'|'status'>&{kits:readonly Pick<SupplyOrder['kits'][number],'id'|'sequence'|'targetFinishedPieces'|'status'>[]};
export type MaterialTiming={days:ReadonlyMap<string,string>;invalidOrders:ReadonlySet<string>;invalidSnapshot:boolean};
/** Validate the recorded versions and their exact kit identity against current order data.
 * No claim that current machine/shift health or physical material issue has been verified.
 */
export function materialTiming(rows:readonly TimingBaseline[],orders:readonly TimingOrder[]):MaterialTiming{
 const days=new Map<string,string>(),invalidOrders=new Set<string>();
 const active=rows.filter(b=>b.revokedAt===null);
 try{activeCapacity(active);}catch{return {days,invalidOrders,invalidSnapshot:true};}
 const byId=new Map(orders.map(o=>[o.id,o]));
 if(byId.size!==orders.length)return {days,invalidOrders,invalidSnapshot:true};
 for(const row of active){
  try{
   const o=byId.get(row.workOrderId);if(!o||!['RELEASED','IN_PROGRESS'].includes(o.status))throw new Error('order');
   const raw=row.evidence as {orderId?:unknown;orderNumber?:unknown;plannedQuantity?:unknown;expectedKits?:unknown;first?:unknown;finish?:unknown};
   const detail=baselineDetails(row.evidence),ops=detail.operations;
   if(raw.orderId!==o.id||raw.orderNumber!==o.orderNumber||raw.plannedQuantity!==o.quantity||raw.first!==row.firstAt.toISOString()||raw.finish!==row.finishAt.toISOString())throw new Error('identity');
   if(ops.reduce((a,b)=>a<b.start?a:b.start,ops[0].start)!==raw.first||ops.reduce((a,b)=>a>b.end?a:b.end,ops[0].end)!==raw.finish)throw new Error('range');
   const kits=o.kits.filter(k=>k.status!=='CANCELLED');
   const groups=new Map<string,typeof ops>();
   for(const op of ops){const list=groups.get(op.kitId)??[];list.push(op);groups.set(op.kitId,list);}
   if(groups.size!==raw.expectedKits||groups.size!==kits.length||new Set(kits.map(k=>k.id)).size!==kits.length||new Set(kits.map(k=>k.sequence)).size!==kits.length)throw new Error('coverage');
   const local=new Map<string,string>();
   for(const k of kits){
    const group=groups.get(k.id)?.slice().sort((a,b)=>a.sequence-b.sequence);
    if(!group?.length||!['PREPARED','ISSUED','ACCEPTED'].includes(k.status)||group.some((op,i)=>op.sequence!==i+1||op.kitSequence!==k.sequence||op.target!==k.targetFinishedPieces||(i>0&&op.start<group[i-1].end)))throw new Error('kit');
    const day=tehranDay(new Date(group[0].start));if(!validDay(day)||days.has(k.id))throw new Error('date');local.set(k.id,day);
   }
   for(const [id,day] of local)days.set(id,day);
  }catch{invalidOrders.add(row.workOrderId);}
 }
 return {days,invalidOrders,invalidSnapshot:false};
}
