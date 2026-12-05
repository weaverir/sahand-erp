/** Read-only summaries of already validated planning evidence. */
import type { analyzeDeviation } from './aps-deviation-policy.ts';
import { planningAlerts } from './aps-deviation-policy.ts';

export function summarizeSipeDeviation(data:ReturnType<typeof analyzeDeviation>){
  const now=Date.parse(data.asOf);
  const horizon=now+14*86400000;
  const rows=data.rows.filter(r=>['RELEASED','IN_PROGRESS','PAUSED'].includes(r.orderStatus));
  const alerts=new Map(planningAlerts(data).map(a=>[String(a.identity[0]),a]));
  const machineMap=new Map<string,{id:string;name:string;minutes:number}>();
  const packs={UNSTARTED:0,IN_PROGRESS:0,FINAL_VERIFIED:0,AWAITING_HANDOVER:0,REVIEW:0};
  for(const r of rows){
    for(const p of r.packStates)packs[p.state]++;
    for(const o of r.ops){
      const ms=Math.min(Date.parse(o.end),horizon)-Math.max(Date.parse(o.start),now);
      if(ms<=0)continue;
      const m=machineMap.get(o.machineId)??{id:o.machineId,name:o.machine,minutes:0};
      m.minutes+=ms/60000;machineMap.set(o.machineId,m);
    }
  }
  const orders=rows.map(r=>({baselineId:r.baselineId,orderNumber:r.orderNumber,finish:r.finish,due:r.due,target:r.target,plannedDue:r.plannedDue,actualGood:r.actualGood,gap:Math.max(0,r.gap),needsReview:alerts.has(r.baselineId),overdue:alerts.get(r.baselineId)?.overdue??false})).sort((a,b)=>Number(b.overdue)-Number(a.overdue)||Number(b.needsReview)-Number(a.needsReview)||a.finish.localeCompare(b.finish)||a.baselineId.localeCompare(b.baselineId));
  return {asOf:data.asOf,horizon:new Date(horizon).toISOString(),baselineCount:data.rows.length,activeBaselineCount:rows.length,reviewCount:orders.filter(o=>o.needsReview).length,overdueOperations:rows.reduce((n,r)=>n+r.overdue,0),packs,orders,machines:[...machineMap.values()].sort((a,b)=>b.minutes-a.minutes||a.id.localeCompare(b.id))};
}

type MaterialOverview={today:string;forecasts:readonly {sku:string;name:string;location:string;profile:{itemId:string;locationId:string;unit:string};result:null|{status:string;actionBy:string|null;firstShortage:string|null;suggestedQuantity:string;timing:{invalid:boolean}}}[];missing:readonly unknown[];unsupportedCount:number;readiness:readonly {state:string}[]};
export function summarizeSipeSupply(s:MaterialOverview){
 const statuses={OK:0,MONITOR:0,ACTION_DUE:0,STOP_RISK:0,QUANTITY_OUTSIDE_PROFILE:0,REVIEW:0};
 const readiness={COVERED:0,FREE_STOCK:0,CONDITIONAL_PURCHASE:0,UNKNOWN:0};
 const attention=s.forecasts.flatMap(r=>{
   const status=r.result?.status;
   const known=status==='OK'||status==='MONITOR'||status==='ACTION_DUE'||status==='STOP_RISK'||status==='QUANTITY_OUTSIDE_PROFILE';
   if(known)statuses[status]++;else statuses.REVIEW++;
   if(known&&(status==='OK'||status==='MONITOR')&&!r.result?.timing.invalid)return [];
   return [{itemId:r.profile.itemId,locationId:r.profile.locationId,sku:r.sku,name:r.name,location:r.location,unit:r.profile.unit,status:known?status:'REVIEW',timingReview:r.result?.timing.invalid??false,quantity:known?r.result?.suggestedQuantity??null:null,actionBy:known?r.result?.actionBy??null:null,firstShortage:known?r.result?.firstShortage??null:null}];
 }).sort((a,b)=>Number(b.status==='STOP_RISK')-Number(a.status==='STOP_RISK')||(a.actionBy??'9999').localeCompare(b.actionBy??'9999')||a.itemId.localeCompare(b.itemId)||a.locationId.localeCompare(b.locationId));
 for(const r of s.readiness){if(r.state==='COVERED'||r.state==='FREE_STOCK'||r.state==='CONDITIONAL_PURCHASE')readiness[r.state]++;else readiness.UNKNOWN++;}
 return {today:s.today,profileCount:s.forecasts.length,statuses,readiness,missingCount:s.missing.length,unsupportedCount:s.unsupportedCount,attention};
}
