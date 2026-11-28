/** Purchase authorization is not an order, stock movement or financial commitment. */
export const PURCHASE_BASE = ["warehouse.stock.view", "items.items.view", "warehouse.purchase_request.view"] as const;
export const PURCHASE_CREATE = "warehouse.purchase_request.create";
export const PURCHASE_APPROVE = "warehouse.purchase_request.approve";
export const PURCHASE_STATUSES = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"] as const;
export type PurchaseStatus = typeof PURCHASE_STATUSES[number];
export type PurchaseDecision = "APPROVE" | "REJECT" | "CANCEL";
export type PurchaseCommand = {action:"REQUEST";requestId:string;sku:string;supplierCode:string;quantity:string;note:string} | {action:PurchaseDecision;requestId:string;expectedRevision:number;note:string};
export class PurchaseError extends Error {
  readonly statusCode: number;
  constructor(message:string,statusCode=409){super(message);this.name="PurchaseError";this.statusCode=statusCode;}
}
function bad(message:string):never{throw new PurchaseError(message,400);}
function obj(v:unknown,keys:string[]):Record<string,unknown>{if(!v||typeof v!=="object"||Array.isArray(v))bad("بدنه نامعتبر است.");const r=v as Record<string,unknown>;if(Object.keys(r).some(k=>!keys.includes(k)))bad("فیلد ناشناس است.");return r;}
function code(v:unknown):string{if(typeof v!=="string"||!v.trim()||v.trim().length>128||/[\x00-\x1f\x7f]/.test(v))bad("کد نامعتبر است.");return v.trim();}
function id(v:unknown):string{if(typeof v!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v))bad("شناسه درخواست نامعتبر است.");return v;}
function note(v:unknown):string{if(typeof v!=="string"||v.trim().length<3||v.trim().length>1000)bad("شرح باید ۳ تا ۱۰۰۰ نویسه باشد.");return v.trim();}
export function purchaseQuantity(v:unknown,unit:string):string{
  if(!["PIECE","METER","KILOGRAM","GRAM","LITER","BOX","ROLL","SET"].includes(unit))bad("واحد نامعتبر است.");
  if(typeof v!=="string"||!/^(0|[1-9][0-9]{0,13})(\.[0-9]{1,4})?$/.test(v))bad("مقدار اعشاری نامعتبر است.");
  const [whole,frac=""]=v.split(".");const fraction=frac.replace(/0+$/,"");
  if(whole==="0"&&!fraction)bad("مقدار باید مثبت باشد.");
  if(["PIECE","BOX","ROLL","SET"].includes(unit)&&fraction)bad("مقدار شمارشی باید صحیح باشد.");
  return whole+(fraction?"."+fraction:"");
}
export function parsePurchaseCommand(raw:unknown):PurchaseCommand{
  const v=obj(raw,["action","requestId","sku","supplierCode","quantity","note","expectedRevision"]);
  if(v.action==="REQUEST"){
    obj(v,["action","requestId","sku","supplierCode","quantity","note"]);
    return {action:"REQUEST",requestId:id(v.requestId),sku:code(v.sku),supplierCode:code(v.supplierCode),quantity:purchaseQuantity(v.quantity,"METER"),note:note(v.note)};
  }
  obj(v,["action","requestId","expectedRevision","note"]);
  if(v.action!=="APPROVE"&&v.action!=="REJECT"&&v.action!=="CANCEL")bad("عملیات نامعتبر است.");
  if(v.expectedRevision!==1)bad("نسخه درخواست نامعتبر است.");
  return {action:v.action,requestId:id(v.requestId),expectedRevision:1,note:note(v.note)};
}
export function purchaseTransition(current:{status:PurchaseStatus;revision:number;requestedByUserId:string},input:Exclude<PurchaseCommand,{action:"REQUEST"}>,actor:string):PurchaseStatus{
  if(current.status!=="PENDING"||current.revision!==input.expectedRevision)throw new PurchaseError("درخواست قبلاً تعیین تکلیف شده یا نسخه تغییر کرده است.");
  if(input.action==="CANCEL"){
    if(current.requestedByUserId!==actor)throw new PurchaseError("فقط ثبت‌کننده می‌تواند درخواست باز را لغو کند.",403);
    return "CANCELLED";
  }
  if(current.requestedByUserId===actor)throw new PurchaseError("بررسی درخواست باید مستقل از ثبت‌کننده باشد.",403);
  return input.action==="APPROVE"?"APPROVED":"REJECTED";
}
export function parsePurchaseQuery(p:URLSearchParams){
  const keys=[...p.keys()];if(keys.some(k=>!["status","page","requestId"].includes(k))||new Set(keys).size!==keys.length)bad("فیلتر نامعتبر است.");
  const status=p.get("status")??"PENDING";if(status!=="ALL"&&!PURCHASE_STATUSES.includes(status as PurchaseStatus))bad("وضعیت نامعتبر است.");
  const page=p.get("page")??"1";if(!/^[1-9][0-9]{0,2}$/.test(page)||Number(page)>200)bad("صفحه نامعتبر است.");
  return {status:status as PurchaseStatus|"ALL",page:Number(page),requestId:p.has("requestId")?id(p.get("requestId")):null};
}
export async function readPurchaseJson(request:Request):Promise<unknown>{
  if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")throw new PurchaseError("نوع محتوا باید JSON باشد.",415);
  const length=request.headers.get("content-length");if(length!==null&&(!/^\d+$/.test(length)||Number(length)>8192))throw new PurchaseError("حجم درخواست بیش از حد مجاز است.",413);
  if(!request.body)bad("بدنه درخواست لازم است.");
  const reader=request.body.getReader();const chunks:Uint8Array[]=[];let size=0;
  try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();throw new PurchaseError("حجم درخواست بیش از حد مجاز است.",413);}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch{return bad("JSON نامعتبر است.");}
}
