import { parseStockDecimal, formatStockDecimal } from './stock-availability-policy.ts';
import { DeskError } from '../sales/order-policy.ts';
const units=['PIECE','BOX','ROLL','SET','METER','KILOGRAM','GRAM','LITER'] as const;
export const SUPPLY_VIEW=['warehouse.stock.view','items.items.view','warehouse.purchase_request.view'] as const;
const fail=(message:string,status=409):never=>{throw new DeskError(message,status);};
export function initialSupplyRequests(needs:readonly {itemId:string;sku:string;name:string;unit:string;required:string;free:string;shortage:string}[],start:string){
  const requiredBy=new Date(start+'T00:00:00.000Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!Number.isFinite(requiredBy.getTime())||requiredBy.toISOString().slice(0,10)!==start||needs.length>200||new Set(needs.map(n=>n.itemId)).size!==needs.length)return fail('اطلاعات نیاز مواد نامعتبر است.');
  return needs.flatMap(n=>{
    const unit=units.find(u=>u===n.unit);if(!unit||!n.itemId||!n.sku||!n.name)return fail('هویت یا واحد ماده نامعتبر است.');
    const required=parseStockDecimal(n.required),free=parseStockDecimal(n.free),shortage=parseStockDecimal(n.shortage),zero=BigInt(0);
    if(required<=zero||shortage!==(required>free?required-free:zero)||(['PIECE','BOX','ROLL','SET'].includes(unit)&&[required,free,shortage].some(q=>q%BigInt(10000)!==zero)))return fail('مقدار کسری مواد ناسازگار است.');
    return shortage===zero?[]:[{itemId:n.itemId,itemSku:n.sku,itemName:n.name,unit:unit,requiredQuantity:n.required,coveredQuantity:formatStockDecimal(required-shortage),quantity:n.shortage,requiredBy}];
  });
}
export function parseSupplyQuery(p:URLSearchParams){
  const keys=[...p.keys()];if(new Set(keys).size!==keys.length||keys.some(k=>!['q','page'].includes(k)))return fail('فیلتر نامعتبر است.',400);
  const q=(p.get('q')??'').trim(),page=p.get('page')??'1';
  if(q.length>80||/[\x00-\x1f\x7f]/.test(q)||!/^\d{1,3}$/.test(page)||Number(page)<1||Number(page)>200)return fail('جست‌وجو یا صفحه نامعتبر است.',400);
  return {q,page:Number(page)};
}
