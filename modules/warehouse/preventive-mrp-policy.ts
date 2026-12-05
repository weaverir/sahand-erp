/** Pure advisory MRP. No database or operational writes. All quantities are Decimal(18,4).
 * Inputs must share item, unit and location. Free stock excludes ALL active holds;
 * demand is outstanding AFTER the same holds and posted issues have been deducted.
 * Supply lead times are calendar days, inclusive quantity ceilings, no extrapolation.
 */
import {parseStockDecimal as qty,formatStockDecimal as fmt} from './stock-availability-policy.ts';
import {validDay} from './supply-forecast-policy.ts';
const zero=BigInt(0),scale=BigInt(10000);
const units=['PIECE','BOX','ROLL','SET','METER','KILOGRAM','GRAM','LITER'];
const measured=new Set(['METER','KILOGRAM','GRAM','LITER']);
const fail=(s:string):never=>{throw new Error(s);};
const id=(s:string)=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
function shift(day:string,n:number){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);const s=d.toISOString().slice(0,10);if(!validDay(s))return fail('تاریخ خارج از محدوده');return s;}
export type PreventiveSupplyStatus='OK'|'MONITOR'|'ACTION_DUE'|'STOP_RISK'|'QUANTITY_OUTSIDE_PROFILE';
export type SupplyLeadTier={maxQuantity:string;leadDays:number};
export type PreventiveProfile={itemId:string;locationId:string;unit:string;safetyStock:string;bufferDays:number;tiers:SupplyLeadTier[]};
export type NetDemand={id:string;orderId:string;day:string;outstanding:string};
export type ConditionalReceipt={id:string;day:string;quantity:string};
export type PreventiveInput={profile:PreventiveProfile;today:string;horizonDays:number;freeVerified:string;demands:NetDemand[];receipts:ConditionalReceipt[]};
function amount(s:string,unit:string){if(typeof s!=='string')return fail('مقدار نامعتبر');const q=qty(s);if(!measured.has(unit)&&q%scale!==zero)return fail('مقدار شمارشی اعشاری است');return q;}
export function validatePreventiveProfile(p:PreventiveProfile){
 if(!p||!id(p.itemId)||!id(p.locationId)||!units.includes(p.unit)||!Number.isInteger(p.bufferDays)||p.bufferDays<0||p.bufferDays>90||!Array.isArray(p.tiers)||!p.tiers.length||p.tiers.length>30)return fail('پروفایل تأمین نامعتبر است');
 const safety=amount(p.safetyStock,p.unit);let previous=zero,days=0;
 const tiers=p.tiers.map(t=>{const max=amount(t.maxQuantity,p.unit);if(max<=previous||!Number.isInteger(t.leadDays)||t.leadDays<1||t.leadDays>365||t.leadDays<days)return fail('بازه مقدار و مدت تأمین نامعتبر است');previous=max;days=t.leadDays;return {max,leadDays:t.leadDays};});
 return {safety,tiers};
}
const signed=(n:bigint)=>n<zero?'-'+fmt(-n):fmt(n);
export function forecastPreventiveSupply(input:PreventiveInput){
 const {profile:p,today,horizonDays}=input,{safety,tiers}=validatePreventiveProfile(p);
 if(!validDay(today)||!Number.isInteger(horizonDays)||horizonDays<1||horizonDays>365||!Array.isArray(input.demands)||input.demands.length>10000||!Array.isArray(input.receipts)||input.receipts.length>10000)return fail('افق یا شواهد نامعتبر است');
 const end=shift(today,horizonDays),free=amount(input.freeVerified,p.unit),seen=new Set<string>(),demandByDay=new Map<string,bigint>(),receiptByDay=new Map<string,bigint>();
 const demandRows=input.demands.map(d=>{if(!id(d.id)||!id(d.orderId)||seen.has(d.id)||!validDay(d.day))return fail('نیاز تکراری یا نامعتبر');seen.add(d.id);return {...d,day:d.day<today?today:d.day,q:amount(d.outstanding,p.unit)};});
 for(const d of demandRows){if(d.day<=end)demandByDay.set(d.day,(demandByDay.get(d.day)??zero)+d.q);}
 seen.clear();for(const r of input.receipts){if(!id(r.id)||seen.has(r.id)||!validDay(r.day)||r.day<today)return fail('ورودی مشروط تکراری یا تاریخ نامعتبر');seen.add(r.id);const q=amount(r.quantity,p.unit);if(r.day<=end)receiptByDay.set(r.day,(receiptByDay.get(r.day)??zero)+q);}
 let guaranteed=free,conditional=free,firstSafety:string|null=null,firstShortage:string|null=null,conditionalShortage:string|null=null;
 const rows=[];for(let i=0;i<=horizonDays;i++){const day=shift(today,i),d=demandByDay.get(day)??zero,r=receiptByDay.get(day)??zero;guaranteed-=d;conditional-=d; // conservative: a date-only receipt cannot cover that day's consumption
 if(guaranteed<safety&&firstSafety===null)firstSafety=day;if(guaranteed<zero&&firstShortage===null)firstShortage=day;if(conditional<zero&&conditionalShortage===null)conditionalShortage=day;
 conditional+=r;rows.push({day,demand:fmt(d),conditionalReceipt:fmt(r),guaranteedBalance:signed(guaranteed),conditionalBalance:signed(conditional)});}
 const need=guaranteed<safety?safety-guaranteed:zero;
 const tier=tiers.find(t=>t.max>=need);const leadDays=need>zero?tier?.leadDays??null:null;
 const actionBy=firstSafety&&leadDays!==null?shift(firstSafety,-leadDays-p.bufferDays):null;
 const earliestReceipt=leadDays!==null?shift(today,leadDays):null;
 const status:PreventiveSupplyStatus=need===zero?'OK':leadDays===null?'QUANTITY_OUTSIDE_PROFILE':firstShortage&&earliestReceipt!>=firstShortage?'STOP_RISK':actionBy!<=today?'ACTION_DUE':'MONITOR';
 return {itemId:p.itemId,locationId:p.locationId,unit:p.unit,today,end,status,firstSafety,firstShortage,conditionalShortage,actionBy,earliestReceipt,leadDays,suggestedQuantity:fmt(need),conditionalReceiptsPresent:receiptByDay.size>0,affectedOrderIds:[...new Set(demandRows.filter(d=>firstShortage!==null&&d.day>=firstShortage&&d.day<=end&&d.q>zero).map(d=>d.orderId))].sort(),rows};
}
