/** Physical count evidence is not a stock adjustment or measurement certificate. */
export const COUNT_BASE = ["warehouse.stock.view", "items.items.view", "warehouse.stock_count.view"] as const;
export const COUNT_CREATE = "warehouse.stock_count.create";
export const COUNT_APPROVE = "warehouse.stock_count.approve";
export const COUNT_STATUSES = ["OPEN", "SUBMITTED", "APPROVED", "REJECTED", "CANCELLED"] as const;
export type CountStatus = typeof COUNT_STATUSES[number];
export type CountAction = "SUBMIT" | "APPROVE" | "REJECT" | "CANCEL";
export class CountError extends Error { readonly statusCode:number; constructor(message:string,statusCode=409){super(message);this.name="CountError";this.statusCode=statusCode;} }
function bad():never{throw new CountError("ورودی شمارش نامعتبر است.",400);}
const scale=BigInt(10000), max=BigInt("999999999999999999");
const units=["PIECE","BOX","ROLL","SET","METER","KILOGRAM","GRAM","LITER"];
export function countAmount(value:unknown,unit:string):bigint{
  if(typeof value!=="string"||!/^(0|[1-9][0-9]{0,13})(\.[0-9]{1,4})?$/.test(value)||!units.includes(unit))bad();
  const [whole,fraction=""]=value.split(".");const n=BigInt(whole)*scale+BigInt(fraction.padEnd(4,"0"));
  if(n>max||(["PIECE","BOX","ROLL","SET"].includes(unit)&&n%scale!==BigInt(0)))bad();return n;
}
export function countText(n:bigint):string{const a=n<0?-n:n;const f=(a%scale).toString().padStart(4,"0").replace(/0+$/,"");return (n<0?"-":"")+(a/scale).toString()+(f?"."+f:"");}
function id(v:unknown):string{if(typeof v!=="string"||!/^[A-Za-z0-9_-]{5,128}$/.test(v))bad();return v;}
function note(v:unknown):string{if(typeof v!=="string"||v.trim().length<3||v.trim().length>1000)bad();return v.trim();}
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v))bad();const r=v as Record<string,unknown>;if(Object.keys(r).some(k=>!keys.includes(k)))bad();return r;}
export type CountCommand={action:"START";balanceId:string;note:string}|{action:"SUBMIT";countId:string;expectedRevision:1;quantity:string;note:string}|{action:"APPROVE"|"REJECT"|"CANCEL";countId:string;expectedRevision:1|2;note:string};
export function parseCountCommand(raw:unknown):CountCommand{
  const v=obj(raw,["action","balanceId","countId","expectedRevision","quantity","note"]);
  if(v.action==="START"){obj(v,["action","balanceId","note"]);return {action:"START",balanceId:id(v.balanceId),note:note(v.note)};}
  if(v.action==="SUBMIT"){obj(v,["action","countId","expectedRevision","quantity","note"]);if(v.expectedRevision!==1)bad();return {action:"SUBMIT",countId:id(v.countId),expectedRevision:1,quantity:countText(countAmount(v.quantity,"METER")),note:note(v.note)};}
  obj(v,["action","countId","expectedRevision","note"]);if(v.action!=="APPROVE"&&v.action!=="REJECT"&&v.action!=="CANCEL")bad();if(v.expectedRevision!==1&&v.expectedRevision!==2)bad();if(v.action!=="CANCEL"&&v.expectedRevision!==2)bad();return {action:v.action,countId:id(v.countId),expectedRevision:v.expectedRevision,note:note(v.note)};
}
export function countTransition(current:{status:CountStatus;revision:number;createdByUserId:string},cmd:Exclude<CountCommand,{action:"START"}>,actor:string):CountStatus{
  if(current.revision!==cmd.expectedRevision)throw new CountError("نسخه شمارش تغییر کرده است.");
  if(cmd.action==="SUBMIT"||cmd.action==="CANCEL"){
    if(actor!==current.createdByUserId)throw new CountError("فقط شمارشگر مجاز است.",403);
    if(current.status!=="OPEN"&&(cmd.action!=="CANCEL"||current.status!=="SUBMITTED"))throw new CountError("وضعیت شمارش نامعتبر است.");
    return cmd.action==="SUBMIT"?"SUBMITTED":"CANCELLED";
  }
  if(current.status!=="SUBMITTED")throw new CountError("شمارش ارسال نشده است.");
  if(actor===current.createdByUserId)throw new CountError("بررسی باید مستقل باشد.",403);
  return cmd.action==="APPROVE"?"APPROVED":"REJECTED";
}
export type CountRow={id:string;status:string;quantity:string;updatedAt:string};
export function normalizeCountRows(rows:CountRow[],unit:string){
  if(!rows.length||rows.length>3||new Set(rows.map(r=>r.id)).size!==rows.length||new Set(rows.map(r=>r.status)).size!==rows.length)throw new CountError("مانده‌های بچ نامعتبر یا تکراری‌اند.");
  let sum=BigInt(0);const normalized=rows.map(r=>{if(!["AVAILABLE","QUARANTINE","BLOCKED"].includes(r.status)||!Number.isFinite(Date.parse(r.updatedAt)))throw new CountError("مانده نامعتبر است.");const n=countAmount(r.quantity,unit);sum+=n;return {...r,quantity:countText(n)};}).sort((a,b)=>a.id.localeCompare(b.id));
  if(sum>max)throw new CountError("جمع مانده از ظرفیت سند بیشتر است.");return {rows:normalized,bookQuantity:countText(sum)};
}
export function assertCountSnapshot(old:string,current:string){if(old!==current)throw new CountError("مانده یا گردش بچ تغییر کرده است؛ شمارش را لغو یا رد و دوباره آغاز کنید.");}
export function parseCountQuery(p:URLSearchParams){const keys=[...p.keys()];if(keys.some(k=>!["sku","countId","page"].includes(k))||new Set(keys).size!==keys.length)bad();const sku=p.get("sku")?.trim()??"";if(sku.length>128||/[\x00-\x1f\x7f]/.test(sku))bad();const page=p.get("page")??"1";if(!/^[1-9][0-9]{0,2}$/.test(page)||Number(page)>200)bad();return {sku,countId:p.has("countId")?id(p.get("countId")):null,page:Number(page)};}
