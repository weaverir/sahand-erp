/** Advisory-only new demand: no stock, work order, shift, approval or customer commitment. */
import {DeskError} from './order-policy.ts';
import {validDay,tehranDay} from '../warehouse/supply-forecast-policy.ts';
import {forecastPreventiveSupply,type PreventiveProfile} from '../warehouse/preventive-mrp-policy.ts';
import {parseStockDecimal as qty,formatStockDecimal as fmt} from '../warehouse/stock-availability-policy.ts';
import {activeRate,durationMinutes,type Rate} from '../production/aps-policy.ts';
const zero=BigInt(0);
const fail=(s:string,status=409):never=>{throw new DeskError(s,status);};
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
export function parsePreReleaseQuery(p:URLSearchParams,now:Date){
 if([...p.keys()].some(k=>!['orderId','locationId','start'].includes(k)||p.getAll(k).length!==1))return fail('فیلتر نامعتبر است.',400);
 const orderId=p.get('orderId'),locationId=p.get('locationId'),today=tehranDay(now),start=p.get('start')??today;
 if(!id(orderId)||locationId!==null&&!id(locationId)||!validDay(start)||start<today||Date.parse(start+'T00:00:00Z')-Date.parse(today+'T00:00:00Z')>365*86400000)return fail('شناسه یا تاریخ بررسی نامعتبر است.',400);
 return {orderId,locationId,start};
}
export function assertPreReleaseState(r:{stage:string;revision:number;status:string;createdByUserId:string;salesActorId:string|null;released:boolean;start:string;requested:string|null},actor:string,today:string){
 if(r.stage!=='PRODUCTION_PENDING'||r.revision!==2||r.status!=='CONFIRMED'||r.released||!validDay(r.start)||r.start<today||!validDay(r.requested))return fail('فقط سفارش تأییدشده فروش و در انتظار بررسی تولید قابل شبیه‌سازی است.');
 if(!r.salesActorId||r.createdByUserId===actor||r.salesActorId===actor)return fail('بررسی مستقل تولید لازم است.',403);
}
type MaterialNeed={itemId:string;sku:string;name:string;unit:string;required:string;free:string;shortage:string};
type Previous={today:string;end:string;rows:readonly {day:string;demand:string}[];suggestedQuantity:string;firstShortage:string|null;timing:{invalid:boolean};evidence:{freeVerified:string;outstanding:string}};
export function assessNewMaterial(n:MaterialNeed,profile:(PreventiveProfile&{horizonDays:number})|null,prior:Previous|null,today:string,start:string){
 const unknown=(reason:string)=>({...n,priorOutstanding:null,remainingAfterPrior:null,combinedPurchase:null,previousPurchase:null,previousShortage:null,combinedShortage:null,readyDay:null,state:'UNKNOWN' as const,reason});
 if(!profile||!prior)return unknown('MISSING_PROFILE_OR_EVIDENCE');
 if(profile.itemId!==n.itemId||profile.unit!==n.unit||prior.today!==today||prior.timing.invalid||start>prior.end||!validDay(start)||start<today)return unknown('TIMING_OR_HORIZON');
 const free=qty(n.free),required=qty(n.required),old=qty(prior.evidence.outstanding),safety=qty(profile.safetyStock);
 // Reuse the reconciled net outstanding, not gross BOM or held material.
 if(free!==qty(prior.evidence.freeVerified)||prior.rows.reduce((a,r)=>a+qty(r.demand),zero)!==old)return unknown('INCOMPLETE_DEMAND');
 const demands=prior.rows.filter(r=>qty(r.demand)>zero).map((r,i)=>({id:`old${i}`,orderId:'existing',day:r.day,outstanding:r.demand}));
 const forecast=forecastPreventiveSupply({profile,today,horizonDays:profile.horizonDays,freeVerified:n.free,demands:[...demands,{id:'new',orderId:'new-order',day:start,outstanding:n.required}],receipts:[]});
 // Protect existing unreserved demand across the whole horizon before this new order.
 const remaining=free>old?free-old:zero;
 const base={...n,priorOutstanding:fmt(old),remainingAfterPrior:fmt(remaining),combinedPurchase:forecast.suggestedQuantity,previousPurchase:prior.suggestedQuantity,previousShortage:prior.firstShortage,combinedShortage:forecast.firstShortage};
 if(free>=old+required+safety)return {...base,state:'FREE_STOCK' as const,readyDay:today,reason:'NONE'};
 if(forecast.earliestReceipt===null)return {...base,state:'UNKNOWN' as const,readyDay:null,reason:'OUTSIDE_TIER'};
 const d=new Date(forecast.earliestReceipt+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+profile.bufferDays+1);const readyDay=d.toISOString().slice(0,10);
 return readyDay>forecast.end?{...base,state:'UNKNOWN' as const,readyDay:null,reason:'TIMING_OR_HORIZON'}:{...base,state:'CONDITIONAL_PURCHASE' as const,readyDay,reason:'ASSUMED_PURCHASE'};
}
export type TechnicalStep={id:string;name:string;inputUnit:string|null;outputUnit:string|null;incomingMultiplier:string|null;workCenterCode:string|null};
export type TechnicalRate=Rate&{machineActive:boolean;managed:boolean;workCenterCode:string|null};
/** Lower bound on sum of processing minutes at fastest APPROVED STANDARD, not elapsed time. */
export function estimateTechnicalLoad(steps:readonly TechnicalStep[],targets:readonly number[],rates:readonly TechnicalRate[],now:Date){
 return steps.map(step=>{
  const candidates=step.inputUnit==='PIECE'&&step.outputUnit==='PIECE'&&step.incomingMultiplier===null&&step.workCenterCode?rates.filter(r=>r.stepId===step.id&&r.machineActive&&r.managed&&r.workCenterCode===step.workCenterCode):[];
  const valid=[...new Set(candidates.map(r=>r.machineId))].flatMap(id=>{const r=activeRate(candidates,id,step.id,now);return r?[r]:[];}).sort((a,b)=>{const d=qty(b.rate)-qty(a.rate);return d>zero?1:d<zero?-1:a.machineId.localeCompare(b.machineId);});
  const rate=valid[0];
  return {stepId:step.id,step:step.name,workCenter:step.workCenterCode,candidateMachines:valid.map(r=>r.machineId),rate:rate?.rate??null,minutes:rate?targets.reduce((sum,n)=>sum+durationMinutes(n,rate.rate,null,0).minutes,0):null};
 });
}
