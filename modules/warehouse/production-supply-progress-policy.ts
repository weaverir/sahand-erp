import { DeskError } from '../sales/order-policy.ts';
import { aggregateKitNeeds, compareNeeds } from '../sales/production-release-policy.ts';
import { KIT_MEASURED_UNIT_SET, KIT_REFERENCE_TYPE } from './material-kit-policy.ts';
import { parseStockDecimal, formatStockDecimal } from './stock-availability-policy.ts';
import type { KitMaterial } from '../production/material-kit-plan.ts';
const zero=BigInt(0), scale=BigInt(10000);
const fail=(message:string):never=>{throw new DeskError(message,409);};
function record(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))return fail('سند مبنای تولید نامعتبر است.');return v as Record<string,unknown>;}
function string(v:unknown):string{if(typeof v!=='string'||!v)return fail('اطلاعات مبنای تولید ناقص است.');return v;}
export function parseSupplyId(value:unknown):string{if(typeof value!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(value))throw new DeskError('شناسه درخواست نامعتبر است.',400);return value;}
export type SupplySource={salesOrderId:string;itemId:string;sku:string;name:string;unit:string;locationId:string;required:string;initialCovered:string;initialShortage:string;requiredBy:string;salesStatus:string;evidence:unknown};
export type StockSupplySource=Omit<SupplySource,"salesOrderId"|"salesStatus"> & {stockWorkOrderId:string};
export type SupplyKitLine={itemId:string;batchId:string;reservationId:string;quantity:string;reservation:{id:string;itemId:string;batchId:string|null;locationId:string;referenceType:string;referenceId:string;quantity:string;isActive:boolean}};
export type SupplyKit={id:string;sequence:number;targetFinishedPieces:number;sourceLocationId:string;status:string;issuedAt:Date|null;issuedByUserId:string|null;acceptedAt:Date|null;lines:SupplyKitLine[]};
export type SupplyOrder={id:string;lineId:string|null;orderNumber:string;quantity:string;status:string;bomVersionId:string;routingVersionId:string;bomStatus:string;bomSnapshot:unknown;materials:KitMaterial[];kits:SupplyKit[]};
export type SupplyHold={id:string;itemId:string;batchId:string|null;quantity:string;referenceType:string;referenceId:string};
export type SupplyMovement={id:string;itemId:string;batchId:string|null;quantity:string;referenceId:string|null;description:string|null;sourceLocationId:string|null;destinationLocationId:string|null;movementType:string;status:string;postedAt:Date|null};
export type SupplyBalance={itemId:string;batchId:string;verified:string};
const validDate=(d:Date|null)=>d!==null&&Number.isFinite(d.getTime());
function quantity(v:string,unit:string){const n=parseStockDecimal(v);if(!KIT_MEASURED_UNIT_SET.has(unit)&&n%scale!==zero)return fail('مقدار شمارشی اعشاری است.');return n;}
/** Reconcile current kit evidence to the original release; never infer coverage from an incoming receipt. */
function reconcileSupplyProgress(source:SupplySource|StockSupplySource,orders:SupplyOrder[],balances:SupplyBalance[],holds:SupplyHold[],movements:SupplyMovement[],allowInitiallyCovered:boolean){
  const stock='stockWorkOrderId' in source;
  if(!stock&&!['CONFIRMED','IN_PRODUCTION','PARTIALLY_DELIVERED','DELIVERED','DISPATCHED'].includes(source.salesStatus))return fail('سفارش فروش لغو شده یا نیازمند بررسی است.');
  const evidence=record(source.evidence), required=quantity(source.required,source.unit),initial=quantity(source.initialCovered,source.unit), shortage=quantity(source.initialShortage,source.unit);
  if(required<=zero||(!allowInitiallyCovered&&shortage<=zero)||initial+shortage!==required||evidence.sourceLocationId!==source.locationId||evidence.start!==source.requiredBy||!Array.isArray(evidence.orders)||!Array.isArray(evidence.needs)||evidence.orders.length!==orders.length||orders.length<1||orders.length>10||evidence.needs.length>200)return fail('سند اولیه درخواست با سفارش تطابق ندارد.');
  const original=evidence.needs.map(record).filter(n=>n.itemId===source.itemId);
  if(original.length!==1||original[0].unit!==source.unit||quantity(string(original[0].required),source.unit)!==required||quantity(string(original[0].shortage),source.unit)!==shortage)return fail('کسری اولیه با سند تأیید تولید تطابق ندارد.');
  const identities=new Set<string>(),orderIds=new Set<string>();
  const inputs=orders.map(o=>{
    const row=evidence.orders as unknown[];
    const identity=stock?o.id:o.lineId;
    const match=row.map(record).filter(r=>stock?r.workOrderId===o.id:r.lineId===o.lineId);
    if(!identity||(stock&&(orders.length!==1||o.id!==source.stockWorkOrderId||o.lineId!==null||evidence.workOrderId!==o.id))||identities.has(identity)||orderIds.has(o.id)||match.length!==1||match[0].orderNumber!==o.orderNumber||match[0].quantity!==o.quantity||match[0].bomVersionId!==o.bomVersionId||match[0].routingVersionId!==o.routingVersionId||!['RELEASED','IN_PROGRESS','PAUSED','COMPLETED'].includes(o.status)||o.bomStatus!=='APPROVED')return fail('دستور تولید تغییر کرده، لغو شده یا خارج از سند اولیه است.');
    identities.add(identity);orderIds.add(o.id);
    const snapshot=record(o.bomSnapshot);
    if(snapshot.id!==o.bomVersionId||!Array.isArray(snapshot.materials)||snapshot.materials.length!==o.materials.length||o.materials.length>100)return fail('نسخه فرمول ساخت با سند اولیه سازگار نیست.');
    const materials=snapshot.materials.map(v=>{const m=record(v);return {itemId:string(m.itemId),sku:string(m.sku),name:string(m.name),unit:string(m.unit),perFinishedUnit:string(m.perFinishedUnit),wastePercentage:string(m.wastePercentage)};});
    // A material rename alone is harmless; quantities, identities and units must still match.
    for(const m of materials){const same=o.materials.filter(x=>x.itemId===m.itemId);if(same.length!==1||same[0].unit!==m.unit||same[0].perFinishedUnit!==m.perFinishedUnit||same[0].wastePercentage!==m.wastePercentage)return fail('فرمول ساخت پس از تأیید تغییر کرده است.');}
    return {workOrderId:o.id,orderNumber:o.orderNumber,status:'RELEASED',plannedQuantity:o.quantity,bomStatus:o.bomStatus,materials};
  });
  const demand=aggregateKitNeeds(inputs),need=demand.needs.find(n=>n.itemId===source.itemId);
  if(!need||need.unit!==source.unit||quantity(need.required,source.unit)!==required||demand.count!==evidence.kitCount)return fail('نیاز فعلی با برنامه اولیه تولید برابر نیست.');
  if(balances.length>5000||holds.length>5000||movements.length>2000)return fail('سقف بررسی سوابق تکمیل شده است.');
  const holdById=new Map(holds.map(h=>[h.id,h]));if(holdById.size!==holds.length||new Set(movements.map(m=>m.id)).size!==movements.length)return fail('سابقه تکراری رزرو یا حواله وجود دارد.');
  const seenKits=new Set<string>(),seenLines=new Set<string>(),seenMoves=new Set<string>();
  let reserved=zero,issued=zero;
  const detail:{workOrder:string;sequence:number;status:string;required:string;reserved:string;issued:string;outstanding:string}[]=[];
  for(const [index,o] of orders.entries()){
    const plan=demand.plans[index];if(o.kits.length>100)return fail('تعداد بسته‌های تاریخی از سقف بررسی بیشتر است.');
    const active=new Map<number,SupplyKit>();
    for(const k of o.kits){if(seenKits.has(k.id)||!plan.kits.some(p=>p.sequence===k.sequence)||!['WAITING_MATERIALS','PREPARED','ISSUED','ACCEPTED','CANCELLED'].includes(k.status))return fail('کیت نامعتبر یا تکراری است.');seenKits.add(k.id);
      if(k.status==='CANCELLED'){if(k.lines.some(l=>l.reservation.isActive)||movements.some(m=>m.referenceId===k.id))return fail('کیت لغوشده دارای رزرو یا حواله فعال است.');continue;}
      if(active.has(k.sequence))return fail('بیش از یک کیت فعال برای یک شماره وجود دارد.');active.set(k.sequence,k);
    }
    for(const p of plan.kits){const material=p.materials.find(m=>m.itemId===source.itemId);const k=active.get(p.sequence);if(!material){if(k?.lines.length)return fail('ماده‌ای خارج از فرمول ساخت در کیت ثبت شده است.');continue;}
      const target=quantity(material.required,source.unit);let held=zero,posted=zero;
      if(k){
        if(k.sourceLocationId!==source.locationId||k.targetFinishedPieces!==p.targetFinishedPieces||k.lines.length>100)return fail('محل، مقدار یا تعداد ردیف کیت با برنامه ناسازگار است.');
        const left=['ISSUED','ACCEPTED'].includes(k.status);
        if(left?(!validDate(k.issuedAt)||!k.issuedByUserId||(k.status==='ACCEPTED'?(!validDate(k.acceptedAt)||k.acceptedAt!<k.issuedAt!):k.acceptedAt!==null)):(k.issuedAt!==null||k.issuedByUserId!==null||k.acceptedAt!==null))return fail('وضعیت خروج کیت مستند نیست.');
        for(const l of k.lines){const r=l.reservation,amount=quantity(l.quantity,source.unit);
          if(l.itemId!==source.itemId||!l.batchId||amount<=zero||seenLines.has(l.reservationId)||r.id!==l.reservationId||r.itemId!==l.itemId||r.batchId!==l.batchId||r.locationId!==source.locationId||r.referenceType!==KIT_REFERENCE_TYPE||r.referenceId!==k.id||quantity(r.quantity,source.unit)!==amount||r.isActive===left)return fail('هویت رزرو کیت یا مقدار آن مغایرت دارد.');
          seenLines.add(l.reservationId);
          if(left){const matches=movements.filter(m=>m.referenceId===k.id&&m.description===`Kit line ${l.reservationId}`);if(matches.length!==1)return fail('حواله قطعی ردیف کیت یافت نشد.');const m=matches[0];if(m.itemId!==l.itemId||m.batchId!==l.batchId||m.sourceLocationId!==source.locationId||m.destinationLocationId!==null||m.movementType!=='ISSUE'||m.status!=='POSTED'||!validDate(m.postedAt)||quantity(m.quantity,source.unit)!==amount||holdById.has(r.id))return fail('حواله یا رزرو خروج کیت مغایرت دارد.');seenMoves.add(m.id);posted+=amount;}
          else {const h=holdById.get(r.id);if(!h||h.itemId!==l.itemId||h.batchId!==l.batchId||h.referenceType!==KIT_REFERENCE_TYPE||h.referenceId!==k.id||quantity(h.quantity,source.unit)!==amount)return fail('رزرو فعال در انبار یافت نشد.');held+=amount;}
        }
        if(held+posted>target||k.status!=='WAITING_MATERIALS'&&held+posted!==target)return fail('مقدار مواد کیت با برنامه سازگار نیست.');
      }
      if(o.status==='COMPLETED'&&posted!==target)return fail('دستور تکمیل‌شده دارای مواد تحویل‌نشده است.');
      reserved+=held;issued+=posted;detail.push({workOrder:o.orderNumber,sequence:p.sequence,status:k?.status??'NOT_PREPARED',required:formatStockDecimal(target),reserved:formatStockDecimal(held),issued:formatStockDecimal(posted),outstanding:formatStockDecimal(target-held-posted)});
    }
  }
  if(seenMoves.size!==movements.length||holds.some(h=>h.referenceType===KIT_REFERENCE_TYPE&&seenKits.has(h.referenceId)&&!seenLines.has(h.id)))return fail('حواله یا رزرو اضافی کیت نیازمند بررسی است.');
  const outstanding=required-reserved-issued;
  if(outstanding<zero)return fail('پوشش مواد از نیاز بیشتر است.');
  if(!stock&&['DELIVERED','DISPATCHED'].includes(source.salesStatus)&&outstanding!==zero)return fail('سفارش ارسال یا تحویل‌شده دارای مانده مواد است؛ بررسی دستی لازم است.');
  const current=compareNeeds([{...need,required:formatStockDecimal(outstanding)}],balances,holds)[0];
  return {required:source.required,reserved:formatStockDecimal(reserved),issued:formatStockDecimal(issued),outstanding:formatStockDecimal(outstanding),free:current.free,shortage:current.shortage,status:outstanding===zero?'COVERED' as const:current.shortage==='0'?'AWAITING_RESERVATION' as const:'SHORTAGE' as const,detail};
}

/** Existing purchase/shortage path: a positive initial shortage is still mandatory. */
export function calculateSupplyProgress(source:SupplySource|StockSupplySource,orders:SupplyOrder[],balances:SupplyBalance[],holds:SupplyHold[],movements:SupplyMovement[]){
  return reconcileSupplyProgress(source,orders,balances,holds,movements,false);
}
/** Advisory-only reconciliation for approved releases, including initially fully covered ones. */
export function calculatePreventiveSupplyProgress(source:SupplySource|StockSupplySource,orders:SupplyOrder[],balances:SupplyBalance[],holds:SupplyHold[],movements:SupplyMovement[]){
  return reconcileSupplyProgress(source,orders,balances,holds,movements,true);
}
