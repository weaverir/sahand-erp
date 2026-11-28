import { DeskError } from './order-policy.ts';
import { planWorkOrderKits, type KitPlanningInput } from '../production/material-kit-plan.ts';
import { parseStockDecimal, formatStockDecimal } from '../warehouse/stock-availability-policy.ts';
import { KIT_ISSUE_UNIT_SET, KIT_MEASURED_UNIT_SET } from '../warehouse/material-kit-policy.ts';
export const RELEASE_GRANT='production.sales_review.release';
export const RELEASE_VIEW=['production.work_order.view','production.sales_review.view','warehouse.stock.view','items.items.view'] as const;
export const RELEASE_LIMITS={kits:20,kitMaterialLines:200,rows:5000,locations:200,receivers:200} as const;
const fail=(message:string,status=409):never=>{throw new DeskError(message,status);};
function id(v:unknown):string {if(typeof v!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(v))return fail('شناسه نامعتبر است.',400);return v;}
export function parseReleaseQuery(p:URLSearchParams){const keys=[...p.keys()];if(keys.some(k=>!['orderId','locationId','allocateFinished'].includes(k))||new Set(keys).size!==keys.length)return fail('فیلتر نامعتبر است.',400);if(p.has('allocateFinished')&&p.get('allocateFinished')!=='1')return fail('نوع تخصیص نامعتبر است.',400);return {orderId:id(p.get('orderId')),locationId:p.has('locationId')?id(p.get('locationId')):null,...(p.has('allocateFinished')?{allocateFinished:true}: {})};}
export function parseRelease(raw:unknown){if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('درخواست نامعتبر است.',400);const v=raw as Record<string,unknown>;if(Object.keys(v).some(k=>!['orderId','locationId','receiverId','revision','token','note','mode','allocateFinished'].includes(k)))return fail('فیلد نامعتبر است.',400);
  if(v.revision!==3||typeof v.token!=='string'||! /^[a-f0-9]{64}$/.test(v.token)||typeof v.note!=='string'||v.note.trim().length<3||v.note.trim().length>1000||/[\x00-\x1f\x7f]/.test(v.note))return fail('نسخه، پیش‌نمایش یا توضیح نامعتبر است.',400);
  if(v.mode!==undefined&&v.mode!=='PARTIAL_KITS'&&v.mode!=='RESERVE_AVAILABLE')return fail('نوع رزرو نامعتبر است.',400);
  if(v.allocateFinished!==undefined&&v.allocateFinished!==true)return fail('نوع تخصیص نامعتبر است.',400);
  return {orderId:id(v.orderId),locationId:id(v.locationId),allocateFinished:v.allocateFinished===true,receiverId:v.allocateFinished===true&&v.receiverId===''?'':id(v.receiverId),revision:v.revision,token:v.token,note:v.note.trim(),mode:v.mode==='RESERVE_AVAILABLE'?'RESERVE_AVAILABLE' as const:v.mode==='PARTIAL_KITS'?'PARTIAL_KITS' as const:'FULL' as const};
}
export function assertReleaseState(r:{stage:string;revision:number;status:string;createdByUserId:string;salesActorId:string|null;released:boolean;start:string|null;delivery:string|null},actor:string,today:string){
  if(r.released||r.stage!=='SCHEDULE_PROPOSED'||r.revision!==3||r.status!=='CONFIRMED'||!r.start||!r.delivery||r.start>r.delivery||r.start<today)return fail('سفارش دارای پیشنهاد معتبر و قابل تأیید نیست.');
  if(!r.salesActorId||r.createdByUserId===actor||r.salesActorId===actor)return fail('تأیید تولید باید مستقل از ثبت و تأیید فروش باشد.',403);
}
export function aggregateKitNeeds(inputs:KitPlanningInput[]){
  const demand=new Map<string,{itemId:string;sku:string;name:string;unit:string;required:bigint}>();let count=0,lines=0;
  const plans=inputs.map(input=>{const p=planWorkOrderKits(input);count+=p.kits.length;for(const k of p.kits){lines+=k.materials.length;for(const m of k.materials){if(!KIT_ISSUE_UNIT_SET.has(m.unit))return fail('واحد مواد برای کیت پشتیبانی نمی‌شود.');const prior=demand.get(m.itemId);if(prior&&prior.unit!==m.unit)return fail('واحد ماده در سفارش ناسازگار است.');demand.set(m.itemId,{itemId:m.itemId,sku:m.sku,name:m.name,unit:m.unit,required:(prior?.required??BigInt(0))+parseStockDecimal(m.required)});}}return p;});
  if(!count||count>RELEASE_LIMITS.kits||lines>RELEASE_LIMITS.kitMaterialLines)return fail('سفارش از سقف مرحله آزمایشی (۲۰ کیت و ۲۰۰ ردیف مواد) بیشتر است.');
  return {plans,count,lines,needs:[...demand.values()].sort((a,b)=>a.itemId.localeCompare(b.itemId)).map(m=>({...m,required:formatStockDecimal(m.required)}))};
}
export type Need=ReturnType<typeof aggregateKitNeeds>['needs'][number];
export function compareNeeds(needs:Need[], balances:{itemId:string;batchId:string;verified:string}[], reservations:{itemId:string;batchId:string|null;quantity:string}[]){
  const available=new Map<string,bigint>(), units=new Map(needs.map(n=>[n.itemId,n.unit])), used=new Map<string,bigint>();
  const key=(i:string,b:string)=>`${i}:${b}`;
  for(const b of balances){const k=key(b.itemId,b.batchId);if(!units.has(b.itemId)||available.has(k))return fail('بچ موجودی تکراری یا ناسازگار است.');available.set(k,parseStockDecimal(b.verified));}
  for(const r of reservations){if(!r.batchId||!units.has(r.itemId))return fail('رزرو بدون بچ یا هویت نامعتبر نیازمند رسیدگی است.');const k=key(r.itemId,r.batchId);used.set(k,(used.get(k)??BigInt(0))+parseStockDecimal(r.quantity));}
  for(const [k,n] of used)if(n>(available.get(k)??BigInt(0)))return fail('رزروهای قبلی از موجودی قابل تأیید بیشترند؛ ابتدا مغایرت انبار را رفع کنید.');
  return needs.map(n=>{let free=BigInt(0);for(const b of balances.filter(b=>b.itemId===n.itemId)){const k=key(b.itemId,b.batchId),v=available.get(k)??BigInt(0),r=used.get(k)??BigInt(0);if(!KIT_MEASURED_UNIT_SET.has(n.unit)&&(v%BigInt(10000)!==BigInt(0)||r%BigInt(10000)!==BigInt(0)))return fail('موجودی شمارشی اعشاری است.');free+=v-r;}
    const required=parseStockDecimal(n.required),shortage=required>free?required-free:BigInt(0);return {...n,free:formatStockDecimal(free),shortage:formatStockDecimal(shortage)};});
}

/** Reserve only whole kits. A kit that cannot be supplied does not consume any of the budget.
 * Sales line order and kit sequence determine priority; no smaller tail jumps an earlier kit.
 * The remaining quantities are demand, not reservations or automatically approved purchases. */
export function planWholeKitCoverage(plans:ReturnType<typeof aggregateKitNeeds>['plans'],needs:ReturnType<typeof compareNeeds>){
  const free=new Map(needs.map(n=>[n.itemId,parseStockDecimal(n.free)]));
  const allocated=new Map<string,bigint>();
  let prepared=0,total=0;
  const lines=plans.map(plan=>{
    const sequences:number[]=[];let blocked=false;
    for(const kit of plan.kits){
      total++;
      if(blocked||kit.materials.some(m=>!free.has(m.itemId)||parseStockDecimal(m.required)>(free.get(m.itemId)??BigInt(0)))){blocked=true;continue;}
      for(const m of kit.materials){const qty=parseStockDecimal(m.required);free.set(m.itemId,free.get(m.itemId)!-qty);allocated.set(m.itemId,(allocated.get(m.itemId)??BigInt(0))+qty);}
      sequences.push(kit.sequence);prepared++;
    }
    return {lineId:plan.workOrderId,sequences,planned:plan.kits.length,prepared:sequences.length};
  });
  return {prepared,total,lines,materials:needs.map(n=>{const used=allocated.get(n.itemId)??BigInt(0);const remaining=parseStockDecimal(n.required)-used;return {itemId:n.itemId,reserved:formatStockDecimal(used),unreserved:formatStockDecimal(remaining)};})};
}

export const SALES_FINISHED_REFERENCE='SALES_ORDER_LINE';
/** Exact counted stock per location and batch. No unbatched or conflicting holds may be ignored. */
export function allocateFinishedStock(lines:{lineId:string;itemId:string;quantity:string}[],balances:{itemId:string;locationId:string;batchId:string;quantity:string}[],reservations:{itemId:string;locationId:string;batchId:string|null;quantity:string;referenceType?:string;referenceId?:string}[]){
  const scale=BigInt(10000),zero=BigInt(0);
  const count=(s:string)=>{const n=parseStockDecimal(s);if(n%scale!==zero)return fail('موجودی محصول شمارشی اعشاری است.');return n;};
  const key=(i:string,l:string,b:string)=>JSON.stringify([i,l,b]);
  const items=new Set(lines.map(l=>l.itemId));
  if(items.size!==lines.length||new Set(lines.map(l=>l.lineId)).size!==lines.length)return fail('ردیف محصول تکراری است.');
  const free=new Map<string,bigint>();
  for(const b of balances){const k=key(b.itemId,b.locationId,b.batchId);if(!items.has(b.itemId)||!b.batchId||!b.locationId||free.has(k))return fail('بچ محصول آماده نامعتبر یا تکراری است.');free.set(k,count(b.quantity));}
  for(const r of reservations){if(!r.batchId||!items.has(r.itemId)||r.referenceType===SALES_FINISHED_REFERENCE&&lines.some(l=>l.lineId===r.referenceId))return fail('رزرو قبلی محصول آماده نیازمند رسیدگی است.');const k=key(r.itemId,r.locationId,r.batchId),n=count(r.quantity);if(n<=zero||n>(free.get(k)??zero))return fail('رزرو محصول آماده از موجودی معتبر بیشتر است.');free.set(k,free.get(k)!-n);}
  const sorted=[...balances].sort((a,b)=>a.locationId.localeCompare(b.locationId)||a.batchId.localeCompare(b.batchId));
  return lines.map(l=>{const requested=count(l.quantity);if(requested<=zero)return fail('تعداد سفارش نامعتبر است.');let remaining=requested;const allocations:{itemId:string;locationId:string;batchId:string;quantity:string}[]=[];for(const b of sorted.filter(b=>b.itemId===l.itemId)){if(remaining===zero)break;const k=key(b.itemId,b.locationId,b.batchId),available=free.get(k)??zero,n=available<remaining?available:remaining;if(n>zero){allocations.push({itemId:b.itemId,locationId:b.locationId,batchId:b.batchId,quantity:formatStockDecimal(n)});remaining-=n;free.set(k,available-n);}}return {lineId:l.lineId,itemId:l.itemId,requested:l.quantity,allocated:formatStockDecimal(requested-remaining),toProduce:formatStockDecimal(remaining),allocations};});
}
