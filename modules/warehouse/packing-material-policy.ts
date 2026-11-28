import { PackingReadinessError,parsePackingQuery } from './packing-readiness-policy.ts';
import { parseStockDecimal } from './stock-availability-policy.ts';
import { reconcileBatch } from './batch-trace-policy.ts';
import { parseConfirmation,verifyObservedPackages,type StoredPackage,type StoredHold } from './packing-confirmation-policy.ts';
export const PACKING_MATERIALS='warehouse.packing.materials';
export const PACKING_REVERSE='warehouse.packing.reverse';
export const PACKING_MATERIAL_REFERENCE='WarehousePackingMaterialPosting';
export const MAX_MATERIAL_LINES=12;
export const COUNTED_PACKAGING_UNITS=['PIECE','BOX','ROLL','SET'] as const;
const fail=(message:string,status=409):never=>{throw new PackingReadinessError(message,status);};
function exact(raw:unknown,keys:string[]){if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('بدنه نامعتبر است.',400);const o=raw as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return fail('فیلد نامعتبر است.',400);return o;}
function text(v:unknown,max:number,min=1){if(typeof v!=='string'||v!==v.trim()||v.length<min||v.length>max||/[\x00-\x1f\x7f]/.test(v))return fail('متن یا کد نامعتبر است.',400);return v;}
export type MaterialLine={sku:string;batchNumber:string;warehouseCode:string;locationCode:string;quantity:string};
export type MaterialCommand={order:string;manifestId:string;mode:'CONSUME'|'NONE';lines:MaterialLine[];note:string};
export type ReverseCommand={order:string;manifestId:string;unpacked:true;noAutomaticMaterialReturn:true;note:string};
function identity(v:Record<string,unknown>){const manifestId=text(v.manifestId,128);if(!/^[a-zA-Z0-9_-]+$/.test(manifestId))return fail('شناسه سند نامعتبر است.',400);return {order:parsePackingQuery(new URLSearchParams({order:text(v.order,128)})).order!,manifestId,note:text(v.note,500,3)};}
export function parseMaterialCommand(raw:unknown):MaterialCommand{
 const v=exact(raw,['order','manifestId','mode','lines','note']);if(v.mode!=='CONSUME'&&v.mode!=='NONE')return fail('نوع ثبت نامعتبر است.',400);
 if(!Array.isArray(v.lines)||v.lines.length>MAX_MATERIAL_LINES||(v.mode==='NONE'?v.lines.length!==0:v.lines.length===0))return fail('تعداد ردیف مصرف نامعتبر است.',400);
 const lines=v.lines.map(row=>{const l=exact(row,['sku','batchNumber','warehouseCode','locationCode','quantity']);const quantity=text(l.quantity,14);if(!/^[1-9][0-9]{0,13}$/.test(quantity))return fail('مصرف باید عدد صحیح مثبت باشد.',400);return {sku:text(l.sku,120),batchNumber:text(l.batchNumber,160),warehouseCode:text(l.warehouseCode,128),locationCode:text(l.locationCode,128),quantity};});
 if(new Set(lines.map(l=>JSON.stringify([l.sku,l.batchNumber,l.warehouseCode,l.locationCode]))).size!==lines.length)return fail('ردیف مصرف تکراری است.',400);
 return {...identity(v),mode:v.mode,lines};
}
export function parseReverseCommand(raw:unknown):ReverseCommand{const v=exact(raw,['order','manifestId','unpacked','noAutomaticMaterialReturn','note']);if(v.unpacked!==true||v.noAutomaticMaterialReturn!==true)return fail('بازکردن واقعی بسته و عدم برگشت خودکار اقلام باید تأیید شود.',400);return {...identity(v),unpacked:true,noAutomaticMaterialReturn:true};}
/** Compare stored confirmation to current immutable package identities, then verify active holds. */
export function verifyConfirmedEvidence(raw:unknown,order:string,manifestId:string,note:string,packages:StoredPackage[],holds:StoredHold[]){
 const v=exact(raw,['version','packages','observed','holdIds']);if(v.version!==1||!Array.isArray(v.packages)||v.packages.length!==packages.length||!Array.isArray(v.holdIds))return fail('شواهد تأیید فیزیکی نامعتبر است.');
 for(const [i,p] of packages.entries()){const row=exact(v.packages[i],Object.keys(p));if(Object.entries(p).some(([k,value])=>row[k]!==value))return fail('شواهد بسته با سند فعلی تطابق ندارد.');}
 const observed=parseConfirmation({order,manifestId,note,observed:v.observed}).observed;
 const ids=verifyObservedPackages(packages,observed,holds),storedIds=v.holdIds;if(storedIds.length!==ids.length||new Set(storedIds).size!==ids.length||ids.some(id=>!storedIds.includes(id)))return fail('شواهد رزرو تأیید فیزیکی تغییر کرده است.');return ids;
}
export type MaterialStockInput=Parameters<typeof reconcileBatch>[0]&{itemType:string;itemActive:boolean;locationActive:boolean;warehouseActive:boolean;expiryDate:Date|null;locationId:string;balanceId:string;unbatchedHolds:number;now:Date;requested:string};
/** Only approved counted packaging stock with complete ledger and unreserved available quantity. */
export function verifyMaterialStock(input:MaterialStockInput){
 if(input.itemType!=='PACKAGING'||!input.itemActive||!input.locationActive||!input.warehouseActive||input.qualityStatus!=='APPROVED'||!COUNTED_PACKAGING_UNITS.some(u=>u===input.unit)||!Number.isFinite(input.now.getTime())||(input.expiryDate&&(!Number.isFinite(input.expiryDate.getTime())||input.expiryDate<=input.now))||input.unbatchedHolds!==0)return fail('کالای بسته‌بندی شمارشی، فعال و دارای بچ تأییدشده لازم است.');
 try{const amount=parseStockDecimal(input.requested);if(amount<=BigInt(0)||amount%BigInt(10000)!==BigInt(0))return fail('مقدار مصرف نامعتبر است.');
  const trace=reconcileBatch(input);if(!trace.matching||trace.rows.some(r=>r.reservedAboveAvailable||r.qualityConflict))return fail('گردش، مانده یا رزرو بچ ناسازگار است.');
  const balance=input.balances.find(b=>b.id===input.balanceId&&b.locationId===input.locationId&&b.status==='AVAILABLE');const row=trace.rows.find(r=>r.locationId===input.locationId);if(!balance||!row||parseStockDecimal(balance.quantity)!==parseStockDecimal(row.available)||amount>parseStockDecimal(row.available)-parseStockDecimal(row.reserved))return fail('موجودی آزاد اقلام بسته‌بندی کافی نیست.');return balance.quantity;
 }catch(e){if(e instanceof PackingReadinessError)throw e;return fail('شواهد گردش اقلام بسته‌بندی نامعتبر است.');}
}
