import {parseItemLabel,itemLabelCode,ItemLabelError} from './item-label-policy.ts';
import {parseStockDecimal,formatStockDecimal} from './stock-availability-policy.ts';
export const ISSUE_READ=['warehouse.stock.view','items.items.view','warehouse.goods_issue.view'] as const;
export const ISSUE_CREATE='warehouse.goods_issue.create';
export const ISSUE_APPROVE='warehouse.goods_issue.approve';
export const ISSUE_CANCEL='warehouse.goods_issue.cancel';
export const ISSUE_EXPORT='warehouse.goods_issue.export';
export const ISSUE_PATH='/warehouse/issue-slips';
export const ISSUE_REFERENCE='WAREHOUSE_GENERAL_ISSUE';
export const ISSUE_LIMIT=30;
export class IssueError extends Error {constructor(message:string,public readonly statusCode=400){super(message);}}
const fail=(message:string,status=400):never=>{throw new IssueError(message,status);};
const object=(raw:unknown,keys:string[])=>{if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==keys.length||keys.some(k=>!Object.hasOwn(raw,k)))return fail('ساختار درخواست معتبر نیست.');return raw as Record<string,unknown>;};
export const issueId=(v:unknown)=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(v)?v:fail('شناسه معتبر نیست.');
export const slipId=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v)?v:fail('شناسه فیش معتبر نیست.');
function text(v:unknown,max:number){if(typeof v!=='string'||!v.trim()||v.length>max||[...v].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))return fail('متن الزامی یا طول آن نامعتبر است.');return v.trim();}
export function scanItem(raw:unknown){try{return parseItemLabel(raw);}catch(e){if(e instanceof ItemLabelError)return fail(e.message);throw e;}}
const digits=(s:string)=>s.replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));
export function issueQuantity(v:unknown){if(typeof v!=='string'||! /^[1-9]\d{0,8}$/.test(digits(v.trim())))return fail('تعداد باید عدد صحیح مثبت، حداکثر ۹ رقم باشد.');return digits(v.trim());}
export function canIssueItem(itemType:string,baseUnit:string){return ['RAW_MATERIAL','COMPONENT','PACKAGING','CONSUMABLE'].includes(itemType)&&['PIECE','BOX','ROLL','SET'].includes(baseUnit);}
/** The original production QR may identify a finished pack only after server-side receipt verification. */
export function parseIssueCode(raw:unknown){
 if(typeof raw!=='string'||raw.length>512||[...raw].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))return fail('QR معتبر نیست.');
 let code=raw.trim();
 if(/^https?:\/\//i.test(code)){try{const u=new URL(code);if(['/warehouse/material-kits/scan','/production/stations/scan'].includes(u.pathname)&&!u.username&&!u.password&&!u.hash&&[...u.searchParams.keys()].length===1&&u.searchParams.has('code'))code=u.searchParams.get('code')??'';}catch{return fail('نشانی QR معتبر نیست.');}}
 if(/^KIT-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(code))return {kind:'pack' as const,code};
 const itemId=scanItem(raw);return {kind:'item' as const,code:itemLabelCode(itemId),itemId};
}
export function parseIssueDraft(raw:unknown){const v=object(raw,['id','recipient','reason','lines']);if(!Array.isArray(v.lines)||v.lines.length<1||v.lines.length>ISSUE_LIMIT)return fail('فیش باید ۱ تا ۳۰ ردیف داشته باشد.');const seen=new Set<string>(),packs=new Set<string>();const lines=v.lines.map((l:unknown)=>{const r=object(l,['code','balanceId','quantity']);const balanceId=issueId(r.balanceId);if(seen.has(balanceId))return fail('محل و بچ تکراری؛ مقدار ردیف قبلی را اصلاح کنید.');seen.add(balanceId);const code=parseIssueCode(r.code);if(code.kind==='pack'){if(packs.has(code.code))return fail('پک تکراری است.');packs.add(code.code);}return {code:code.code,balanceId,quantity:issueQuantity(r.quantity)};});return {id:slipId(v.id),recipient:text(v.recipient,120),reason:text(v.reason,500),lines};}
export function parseIssueDecision(raw:unknown){const v=object(raw,['id','action','revision','note','confirmed']);if(v.action!=='POST'&&v.action!=='CANCEL'||v.revision!==1||v.confirmed!==true)return fail('تصمیم، نسخه یا تأیید معتبر نیست.');return {id:slipId(v.id),action:v.action,revision:1,note:text(v.note,500)};}
export function parseIssueQuery(raw:Record<string,string|string[]|undefined>){for(const [k,v] of Object.entries(raw))if(!['id','page'].includes(k)||v!==undefined&&typeof v!=='string')return fail('پارامتر معتبر نیست.');const page=raw.page??'1';if(typeof page!=='string'||!/^[1-9]\d{0,3}$/.test(page))return fail('صفحه معتبر نیست.');return {page:Number(page),id:raw.id===undefined?null:slipId(raw.id)};}
export type IssuePosition={balanceId:string;itemId:string;sku:string;name:string;unit:string;batchId:string;batchNumber:string;locationId:string;locationName:string;before:string;free:string;quantity:string;packCode?:string;receiptId?:string;packInitial?:string};
export function freeCounted(before:string,holds:readonly {batchId:string|null;itemId:string;quantity:string;batch:{itemId:string}|null}[],itemId:string,batchId:string){const zero=BigInt(0),scale=BigInt(10000);let total=zero;const amount=parseStockDecimal(before);if(amount%scale!==zero)return fail('مانده شمارشی ناسازگار است.',409);for(const h of holds){const q=parseStockDecimal(h.quantity);if(!h.batchId||h.itemId!==itemId||h.batch?.itemId!==itemId||q<=zero||q%scale!==zero)return fail('رزرو نامطمئن یا بدون بچ؛ خروج عمومی مجاز نیست.',409);if(h.batchId===batchId)total+=q;}if(total>amount)return fail('رزرو بیش از موجودی؛ بررسی دستی لازم است.',409);return formatStockDecimal(amount-total);}

/** A verified finished receipt has exactly one original inbound movement and only known outbound debits. */
export function verifyPackLedger(input:{receiptId:string;itemId:string;batchId:string;locationId:string;initial:string;before:string;receivedAt:Date;inspectedAt:Date;now:Date;movements:readonly {id:string;itemId:string;batchId:string|null;sourceLocationId:string|null;destinationLocationId:string|null;quantity:string;movementType:string;status:string;postedAt:Date|null;referenceType:string|null;referenceId:string|null}[]}){
 const bad=()=>fail('گردش یا مانده پک قابل تطبیق نیست؛ بررسی دستی لازم است.',409);
 const count=(v:string)=>{try{const n=parseStockDecimal(v);if(n%BigInt(10000)!==BigInt(0))return bad();return n;}catch{return bad();}};
 const initial=count(input.initial),before=count(input.before),seen=new Set<string>();let received=0,out=BigInt(0);
 if(initial<=BigInt(0)||initial>BigInt(1000000)||before>initial||input.movements.length<1||input.movements.length>500||![input.receivedAt,input.inspectedAt,input.now].every(d=>Number.isFinite(+d))||+input.receivedAt>+input.inspectedAt||+input.inspectedAt>+input.now)return bad();
 for(const m of input.movements){const q=count(m.quantity);if(!m.id||seen.has(m.id)||m.itemId!==input.itemId||m.batchId!==input.batchId||m.status!=='POSTED'||!m.postedAt||!Number.isFinite(+m.postedAt)||+m.postedAt>+input.now||q<=BigInt(0))return bad();seen.add(m.id);
  if(m.movementType==='PRODUCTION_OUTPUT'){if(m.sourceLocationId!==null||m.destinationLocationId!==input.locationId||m.referenceType!=='ProductionFinishedReceipt'||m.referenceId!==input.receiptId||q!==initial||+m.postedAt!==+input.receivedAt)return bad();received++;}
  else{if(m.sourceLocationId!==input.locationId||m.destinationLocationId!==null||+m.postedAt<+input.inspectedAt||!m.referenceId||!(m.movementType==='ISSUE'&&m.referenceType===ISSUE_REFERENCE||m.movementType==='SALES_SHIPMENT'&&m.referenceType==='WarehouseOrderDispatch'))return bad();out+=q;}}
 if(received!==1||out>initial||initial-out!==before)return bad();return formatStockDecimal(before);
}
