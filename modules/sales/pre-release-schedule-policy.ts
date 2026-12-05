/** Read-only pre-release forecast; virtual IDs never become executable assignments. */
import {ApsError,planHypotheticalSupply,approvedWindows,type Kit,type Slot,type Step,type Interval} from '../production/aps-policy.ts';
import type {ApsCapacity} from '../production/aps-capacity-policy.ts';
import {validDay} from '../warehouse/supply-forecast-policy.ts';
export const PRE_RELEASE_DAYS=14,PRE_RELEASE_BUFFER=15;
export type VirtualResource={stepId:string;machineId:string;machine:string;operatorId:string;operator:string;standardId:string;version:number;rate:string;windows:readonly Interval[]};
export type Occupied={machineId?:string;operatorId?:string;start:Date;end:Date};
export type ForecastLine={id:string;number:string;product:string;quantity:string;steps:readonly Step[];targets:readonly number[]};
export function freeWindows(windows:readonly Interval[],occupied:readonly Occupied[],machineId:string,operatorId:string,now:Date,horizon:Date){
 if(occupied.some(b=>!Number.isFinite(+b.start)||!Number.isFinite(+b.end)||b.start>=b.end||(!b.machineId&&!b.operatorId)))throw new ApsError('شواهد اشغال منابع نامعتبر است.');
 const busy=occupied.filter(b=>b.machineId===machineId||b.operatorId===operatorId).slice().sort((a,b)=>+a.start-+b.start);
 const result:Interval[]=[];
 for(const w of approvedWindows(windows,now,horizon)){
  let cursor=+w.start;
  for(const b of busy){if(+b.end<=cursor||b.start>=w.end)continue;if(+b.start>cursor)result.push({start:new Date(cursor),end:new Date(Math.min(+b.start,+w.end))});cursor=Math.max(cursor,+b.end);if(cursor>=+w.end)break;}
  if(cursor<+w.end)result.push({start:new Date(cursor),end:w.end});
 }
 return result;
}
export function forecastPreReleaseSchedule(input:{lines:readonly ForecastLine[];resources:readonly VirtualResource[];occupied:readonly Occupied[];capacity:ApsCapacity;now:Date;start:string;requested:string;readyDay:string|null;priorUnresolved:number}){
 const {lines,resources,occupied,capacity,now,start,requested,readyDay,priorUnresolved}=input;
 const horizon=new Date(+now+PRE_RELEASE_DAYS*86400000);
 const empty=(reason:string)=>({mode:'PRE_RELEASE_HYPOTHETICAL' as const,reason,priorUnresolved,horizon:horizon.toISOString(),first:null as string|null,finish:null as string|null,late:null as boolean|null,operations:[] as ReturnType<typeof planHypotheticalSupply>['operations'],lines:[] as {id:string;number:string;product:string;finish:string|null;blocked:number}[],slotCount:0});
 if(!Number.isFinite(+now)||!validDay(start)||!validDay(requested)||!Number.isSafeInteger(priorUnresolved)||priorUnresolved<0)throw new ApsError('شواهد زمان‌بندی فرضی نامعتبر است.');
 if(priorUnresolved)return empty('PRIOR_ORDERS_UNRESOLVED');
 if(!readyDay||!validDay(readyDay))return empty('MATERIAL_UNKNOWN');
 if(!lines.length||lines.length>20||new Set(lines.map(l=>l.id)).size!==lines.length||lines.reduce((s,l)=>s+l.targets.length,0)>20||resources.length>3000||occupied.length>5000)throw new ApsError('سقف یا هویت شواهد فرضی نامعتبر است.');
 if(lines.some(l=>!l.targets.length||l.targets.some(t=>!Number.isSafeInteger(t)||t<=0)||l.targets.reduce((a,b)=>a+b,0)!==Number(l.quantity)||l.steps.some(s=>s.setupMinutes===null)))return empty('INCOMPLETE_ROUTE_OR_PACK');
 const earliest=new Date((start>readyDay?start:readyDay)+'T00:00:00+03:30'),due=new Date(requested+'T23:59:59.999+03:30');
 if(earliest>=horizon)return empty('OUTSIDE_HORIZON');
 const kits:Kit[]=[],slots:Slot[]=[];
 for(const l of lines){const orderId=`preview:${l.id}`;for(const [i,target] of l.targets.entries())kits.push({id:`preview:${l.id}:${i+1}`,sequence:i+1,orderId,orderNumber:l.number,product:l.product,target,status:'WAITING_MATERIALS',started:false,received:false,routeValid:true,legacyRuns:0,productUnit:'PIECE',earliest,due,steps:l.steps});
  for(const r of resources.filter(r=>l.steps.some(s=>s.id===r.stepId))){for(const [i,w] of freeWindows(r.windows,occupied,r.machineId,r.operatorId,now,horizon).entries()){
    const id=`preview:${l.id}:${r.stepId}:${r.machineId}:${r.operatorId}:${i}`;
    slots.push({id,sessionId:id,orderId,stepId:r.stepId,machineId:r.machineId,machine:r.machine,operatorId:r.operatorId,operator:r.operator,standardId:r.standardId,version:r.version,rate:r.rate,...w});
    if(slots.length>3000)throw new ApsError('تعداد پنجره‌های فرضی بیش از سقف است.');
  }}
 }
 const result=planHypotheticalSupply(kits,slots,now,horizon,PRE_RELEASE_BUFFER,new Set(),capacity,new Map(kits.map(k=>[k.id,earliest])));
 const byLine=lines.map(l=>{const rows=result.kits.filter(k=>k.orderId===`preview:${l.id}`),blocked=rows.filter(k=>!k.finish||k.reason||k.operations.some(o=>o.setupMinutes===null)).length;return {id:l.id,number:l.number,product:l.product,blocked,finish:!blocked&&rows.length===l.targets.length?rows.reduce((last,k)=>k.finish!>last?k.finish!:last,''):null};});
 const finish=byLine.every(l=>l.finish)?byLine.reduce((last,l)=>l.finish!>last?l.finish!:last,''):null;
 return {...empty(finish?'COMPLETE_CONDITIONAL':'INSUFFICIENT_CAPACITY'),first:finish?result.operations[0]?.start??null:null,finish,late:finish?Date.parse(finish)>+due:null,operations:result.operations,lines:byLine,slotCount:slots.length};
}
