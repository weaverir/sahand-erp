/** Read-only APS scenario with hypothetical material coverage. Never returns approval tokens. */
import {ApsError,planHypotheticalSupply,type Kit,type Slot,type planKits} from './aps-policy.ts';
import {summarizeApsOrders,type ApsOrderInput} from './aps-order-policy.ts';
import type {ApsCapacity} from './aps-capacity-policy.ts';
import {tehranDay,validDay} from '../warehouse/supply-forecast-policy.ts';
import type {MaterialReadinessState,DemandOrigin,SupplyWorkOrderLink} from '../warehouse/conditional-supply-policy.ts';
export type SupplyScenarioSnapshot={today:string;workOrderLinks:readonly SupplyWorkOrderLink[];readiness:readonly {origin?:DemandOrigin;orderId:string;orderNumber:string;state:MaterialReadinessState;readyDay:string|null}[]};
type Input={kits:readonly Kit[];slots:readonly Slot[];orders:readonly ApsOrderInput[];now:Date;horizon:Date;buffer:number;verified:ReadonlySet<string>;capacity:ApsCapacity;standard:ReturnType<typeof planKits>;snapshot:SupplyScenarioSnapshot};
export function buildSupplyScenario({kits,slots,orders,now,horizon,buffer,verified,capacity,standard,snapshot}:Input){
 const bad=()=>{throw new ApsError('شواهد آمادگی مشروط مواد ناسازگار است.',409);};
 if(snapshot.today!==tehranDay(now)||snapshot.workOrderLinks.length>300||snapshot.readiness.length>300)return bad();
 const sources=new Map(snapshot.readiness.map(r=>[r.orderId,r]));
 const sourceId=(r:SupplyWorkOrderLink)=>r.stockWorkOrderId??r.salesOrderId;
 if(snapshot.workOrderLinks.some(r=>Boolean(r.salesOrderId)===Boolean(r.stockWorkOrderId)||r.stockWorkOrderId&&(r.workOrderId!==r.stockWorkOrderId||sources.get(r.stockWorkOrderId)?.origin!=='STOCK_PRODUCTION')||r.salesOrderId&&sources.get(r.salesOrderId)?.origin==='STOCK_PRODUCTION'))return bad();
 const links=new Map(snapshot.workOrderLinks.map(r=>[r.workOrderId,sourceId(r)]));
 if(sources.size!==snapshot.readiness.length||links.size!==snapshot.workOrderLinks.length||[...links.values()].some(id=>!id||!sources.has(id)))return bad();
 for(const r of sources.values())if((r.origin!==undefined&&!['SALES','STOCK_PRODUCTION'].includes(r.origin))||!['COVERED','FREE_STOCK','CONDITIONAL_PURCHASE','UNKNOWN'].includes(r.state)||(r.state==='UNKNOWN'?r.readyDay!==null:(!validDay(r.readyDay)||r.readyDay<snapshot.today)))return bad();
 const ready=new Map<string,Date>();
 for(const k of kits){
   if(k.status!=='WAITING_MATERIALS')continue;
   const r=sources.get(links.get(k.orderId)??'');
   if(!r||!r.readyDay||r.state==='UNKNOWN')continue;
   // V7.1 has already added its safety margin and date-only arrival day.
   // Tehran has UTC+03:30 for the supported planning period. No change to actual earliest.
   const instant=new Date(r.readyDay+'T00:00:00+03:30');
   ready.set(k.id,instant);
 }
 const hypothetical=planHypotheticalSupply(kits,slots,now,horizon,buffer,verified,capacity,ready);
 const current=summarizeApsOrders(orders,standard.kits,verified), coverage=summarizeApsOrders(orders,hypothetical.kits,verified);
 const byKit=new Map(hypothetical.kits.map(k=>[k.id,k]));
 const rows=orders.map((o,i)=>{
   const base=coverage[i], prior=current[i],material=sources.get(links.get(o.id)??'');
   const reasons=new Set(base.reasons.filter(r=>r!=='WAITING_MATERIALS'));
   const scheduled=o.kits.map(k=>byKit.get(k.id));
   if(o.kits.some(k=>k.status==='WAITING_MATERIALS'&&!ready.has(k.id)))reasons.add('SUPPLY_DATE_UNKNOWN');
   if(o.kits.some((k,j)=>{const a=scheduled[j];return !a||a.orderId!==o.id||a.sequence!==k.sequence||a.target!==k.target||a.status!==k.status;}))reasons.add('NO_SCENARIO');
   for(const a of scheduled){if(!a)continue;if(a.reason)reasons.add(a.reason);else if(!a.finish||!a.operations.length||a.operations.some(op=>op.setupMinutes===null))reasons.add('UNVERIFIED_DURATION');}
   const complete=reasons.size===0&&base.expectedKits!==null&&base.expectedKits>0&&scheduled.length===base.expectedKits&&scheduled.every(a=>a&&a.finish&&a.operations.length);
   const finish=complete?new Date(Math.max(...scheduled.map(a=>Date.parse(a!.finish!)))).toISOString():null;
   const first=complete?new Date(Math.min(...scheduled.map(a=>Date.parse(a!.operations[0].start)))).toISOString():null;
   return {id:o.id,orderNumber:o.orderNumber,product:o.product,origin:material?material.origin??'SALES' as const:null,salesOrderId:material?.origin==='STOCK_PRODUCTION'?null:material?.orderId??null,salesOrderNumber:material?.origin==='STOCK_PRODUCTION'?null:material?.orderNumber??null,stockWorkOrderId:material?.origin==='STOCK_PRODUCTION'?material.orderId:null,sourceOrderNumber:material?.orderNumber??null,materialState:material?.state??'UNKNOWN' as const,readyDay:material?.readyDay??null,waiting:base.counts.waiting,priorFinish:prior.finish,first,finish,late:complete?scheduled.some(a=>a?.late===true):null,reasons:[...reasons]};
 });
 // This projection intentionally cannot satisfy the approval evidence contract.
 const groups=snapshot.readiness.map(s=>{const ids=snapshot.workOrderLinks.filter(l=>sourceId(l)===s.orderId).map(l=>l.workOrderId),members=ids.map(id=>rows.find(r=>r.id===id));const complete=ids.length>0&&members.every(r=>r?.finish);return {groupId:s.orderId,origin:s.origin??'SALES' as const,salesOrderId:s.origin==='STOCK_PRODUCTION'?null:s.orderId,stockWorkOrderId:s.origin==='STOCK_PRODUCTION'?s.orderId:null,orderNumber:s.orderNumber,activeWorkOrders:ids.length,readyDay:s.readyDay,materialState:s.state,finish:complete?new Date(Math.max(...members.map(r=>Date.parse(r!.finish!)))).toISOString():null};});
 return {mode:'HYPOTHETICAL_SUPPLY_ONLY' as const,rows,groups,priorPlanned:standard.planned,planned:hypothetical.planned,waitingPlanned:hypothetical.kits.filter(k=>k.status==='WAITING_MATERIALS'&&!k.reason).length,kits:hypothetical.kits.map(k=>({id:k.id,orderId:k.orderId,orderNumber:k.orderNumber,target:k.target,reason:k.reason,late:k.late})),operations:hypothetical.operations.map(o=>({kitId:o.kitId,machineId:o.machineId,machine:o.machine,start:o.start,end:o.end,minutes:o.minutes,step:o.step}))};
}
