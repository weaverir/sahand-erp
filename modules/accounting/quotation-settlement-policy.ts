export const SETTLEMENT_VIEW = "accounting.sales_settlement.view";
export const SETTLEMENT_CREATE = "accounting.sales_settlement.create";
export const PAYMENT_LIMIT = 50;
export const SETTLEMENT_UPDATE = "accounting.sales_settlement.update";
export const SETTLEMENT_APPROVE = "accounting.sales_settlement.approve";
export const VERSION_LIMIT = 1000000;
export class SettlementError extends Error {
  constructor(message:string, public readonly statusCode=400) { super(message); }
}
const bad=(message:string):never=>{throw new SettlementError(message);};
function digits(value:string) {return value.replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));}
function text(value:unknown,max:number,required=true) {
  if(typeof value!=="string"||value.length>max||/[\x00-\x1f\x7f]/.test(value))return bad("متن ورودی نامعتبر است.");
  const normalized=digits(value.normalize("NFKC").replace(/ي/g,"ی").replace(/ك/g,"ک").trim().replace(/\s+/g," "));
  if(normalized.length>max||(required&&!normalized))return bad("متن ورودی نامعتبر است.");
  return normalized;
}
export function settlementId(value:unknown) {
  if(typeof value!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value))return bad("شناسه نامعتبر است.");
  return value;
}
function day(value:unknown) {
  if(typeof value!=="string"||!/^20\d\d-\d\d-\d\d$/.test(value))return bad("تاریخ میلادی معتبر لازم است.");
  const d=new Date(value+"T00:00:00.000Z");
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value)return bad("تاریخ نامعتبر است.");
  return value;
}
export function tehranToday(now=new Date()) {
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  return ["year","month","day"].map(key=>parts.find(p=>p.type===key)?.value).join("-");
}
export function paymentAmount(value:unknown) {
  if(typeof value!=="string"||!/^[1-9]\d{0,17}$/.test(value))return bad("مبلغ باید عدد صحیح مثبت ریالی باشد.");
  return value;
}
export function parsePayment(raw:unknown) {
  const keys=["id","quotationId","revision","version","method","amount","bank","reference","branch","receivedDate","dueDate","note"];
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return bad("فرم نامعتبر است.");
  const v=raw as Record<string,unknown>;
  if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))return bad("فیلدهای فرم نامعتبر است.");
  const method=v.method;
  if(method!=="BANK_TRANSFER"&&method!=="CHEQUE")return bad("روش پرداخت نامعتبر است.");
  if(typeof v.revision!=="string"||v.revision.length!==24)return bad("نسخه سند نامعتبر است.");
  const rev=new Date(v.revision);if(!Number.isFinite(rev.getTime())||rev.toISOString()!==v.revision)return bad("نسخه سند نامعتبر است.");
  if(typeof v.version!=="number"||!Number.isInteger(v.version)||v.version<0||v.version>VERSION_LIMIT)return bad("نسخه پرونده نامعتبر است.");
  const bank=text(v.bank,100).toLowerCase(),reference=text(v.reference,80).toUpperCase();
  if(!/^[A-Z0-9-]+$/.test(reference))return bad("شماره پیگیری یا چک فقط حروف لاتین، عدد و خط تیره باشد.");
  const branch=text(v.branch,100,false),receivedDate=day(v.receivedDate);
  if(method==="BANK_TRANSFER"&&(branch||v.dueDate!==""))return bad("سررسید و شعبه فقط برای چک هستند.");
  if(method==="CHEQUE"&&!branch)return bad("شعبه چک لازم است.");
  return {id:settlementId(v.id),quotationId:settlementId(v.quotationId),revision:v.revision,version:v.version,method:method as "BANK_TRANSFER"|"CHEQUE",amount:paymentAmount(digits(text(v.amount,18))),bank,reference,branch:branch||null,receivedDate,dueDate:method==="CHEQUE"?day(v.dueDate):null,note:text(v.note,500,false)};
}
export type PaymentInput=ReturnType<typeof parsePayment>;
export function summarizePayments(total:string,rows:readonly {method:string;amount:string}[]) {
  const target=BigInt(paymentAmount(total));let bank=BigInt(0),cheques=BigInt(0);
  if(rows.length>PAYMENT_LIMIT)return bad("تعداد ثبت‌ها بیش از سقف پرونده است.");
  for(const row of rows){const amount=BigInt(paymentAmount(row.amount));if(row.method==="BANK_TRANSFER")bank+=amount;else if(row.method==="CHEQUE")cheques+=amount;else return bad("روش پرداخت ذخیره‌شده نامعتبر است.");}
  const registered=bank+cheques;if(registered>target)return bad("جمع ثبت‌ها از مبلغ سند بیشتر است.");
  return {total:target.toString(),bank:bank.toString(),cheques:cheques.toString(),registered:registered.toString(),remaining:(target-registered).toString()};
}
export function parseSettlementPage(raw:Record<string,string|string[]|undefined>) {
  if(Object.keys(raw).some(k=>k!=="page"))return bad("فیلتر نامعتبر است.");
  const page=raw.page??"1";if(typeof page!=="string"||!/^[1-9]\d{0,3}$/.test(page))return bad("صفحه نامعتبر است.");return Number(page);
}

export const SETTLEMENT_FILTERS=["ALL","UNREVIEWED","PENDING","APPROVED","CONVERTED"] as const;
export type SettlementFilter=typeof SETTLEMENT_FILTERS[number];
export function parseSettlementDesk(raw:Record<string,string|string[]|undefined>){
  const {status,...rest}=raw;
  const filter=status??"ALL";
  if(typeof filter!=="string"||!SETTLEMENT_FILTERS.some(x=>x===filter))return bad("وضعیت کارتابل نامعتبر است.");
  return {page:parseSettlementPage(rest),filter:filter as SettlementFilter};
}
export const CHEQUE_VIEW = "accounting.cheque.view";
export const CHEQUE_TRANSFER = "accounting.cheque.transfer";
export const CHEQUE_EVIDENCE = "accounting.cheque.evidence";
export const CHEQUE_IMAGE_VIEW = "accounting.cheque.image_view";
export type PaymentStatus = "REGISTERED" | "CLEARED" | "BOUNCED" | "VOIDED" | "TRANSFERRED" | "TRANSFERRED_CLEARED";
export const PAYMENT_LABELS:Record<PaymentStatus,string>={REGISTERED:"ثبت‌شده / در انتظار وصول",CLEARED:"وصول تأییدشده",BOUNCED:"برگشتی",VOIDED:"ابطال ثبت",TRANSFERRED:"واگذارشده / در انتظار تعیین تکلیف",TRANSFERRED_CLEARED:"وصول نزد گیرنده؛ غیرنقدی"};
export function summarizeSettlement(total:string, rows:readonly {method:string;amount:string;status:PaymentStatus}[]) {
  if(rows.length>PAYMENT_LIMIT)return bad("تعداد ثبت‌ها بیش از سقف پرونده است.");
  let collected=BigInt(0), pendingBank=BigInt(0), pendingCheque=BigInt(0), bounced=BigInt(0), transferred=BigInt(0), transferredCleared=BigInt(0);
  for(const row of rows){
    const amount=BigInt(paymentAmount(row.amount));
    if(row.method!=="BANK_TRANSFER"&&row.method!=="CHEQUE")return bad("روش پرداخت نامعتبر است.");
    switch(row.status){
      case "CLEARED":collected+=amount;break;
      case "REGISTERED":if(row.method==="BANK_TRANSFER")pendingBank+=amount;else pendingCheque+=amount;break;
      case "BOUNCED":if(row.method!=="CHEQUE")return bad("وضعیت پرداخت نامعتبر است.");bounced+=amount;break;
      case "TRANSFERRED":if(row.method!=="CHEQUE")return bad("وضعیت پرداخت نامعتبر است.");transferred+=amount;break;
      case "TRANSFERRED_CLEARED":if(row.method!=="CHEQUE")return bad("وضعیت پرداخت نامعتبر است.");transferredCleared+=amount;break;
      case "VOIDED":break;
      default:return bad("وضعیت پرداخت نامعتبر است.");
    }
  }
  const totals=summarizePayments(total,rows.filter(r=>r.status==="REGISTERED"||r.status==="CLEARED"||r.status==="TRANSFERRED"||r.status==="TRANSFERRED_CLEARED"));
  return {...totals,collected:collected.toString(),pendingBank:pendingBank.toString(),pendingCheque:pendingCheque.toString(),bounced:bounced.toString(),transferred:transferred.toString(),transferredCleared:transferredCleared.toString(),eligible:totals.remaining==="0"&&pendingBank===BigInt(0)};
}
export function parseSettlementDecision(raw:unknown){
  const keys=["quotationId","revision","version","action","paymentId","reason"];
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return bad("فرم نامعتبر است.");
  const v=raw as Record<string,unknown>;
  if(Object.keys(v).length!==keys.length+(v.action==="TRANSFER"?1:0)||keys.some(k=>!Object.hasOwn(v,k))||(v.action==="TRANSFER"&&!Object.hasOwn(v,"recipient")))return bad("فیلدهای فرم نامعتبر است.");
  if(typeof v.revision!=="string"||v.revision.length!==24)return bad("نسخه سند نامعتبر است.");
  const revision=new Date(v.revision);if(!Number.isFinite(revision.getTime())||revision.toISOString()!==v.revision)return bad("نسخه سند نامعتبر است.");
  if(typeof v.version!=="number"||!Number.isInteger(v.version)||v.version<1||v.version>=VERSION_LIMIT)return bad("نسخه پرونده نامعتبر است.");
  const action=v.action;
  if(action!=="CLEAR"&&action!=="BOUNCE"&&action!=="VOID"&&action!=="APPROVE"&&action!=="REOPEN"&&action!=="TRANSFER"&&action!=="TRANSFER_CLEAR"&&action!=="TRANSFER_BOUNCE")return bad("عملیات نامعتبر است.");
  const caseAction=action==="APPROVE"||action==="REOPEN";
  if(caseAction&&v.paymentId!=="")return bad("شناسه پرداخت برای این عملیات مجاز نیست.");
  return {quotationId:settlementId(v.quotationId),revision:v.revision,version:v.version,action,paymentId:caseAction?null:settlementId(v.paymentId),reason:text(v.reason,500),recipient:action==="TRANSFER"?text(v.recipient,200):null};
}
export function nextPaymentStatus(method:string,status:PaymentStatus,action:string,approved:boolean):PaymentStatus {
  if(method==="CHEQUE"&&action==="TRANSFER"&&status==="REGISTERED")return "TRANSFERRED";
  if(method==="CHEQUE"&&action==="TRANSFER_CLEAR"&&status==="TRANSFERRED")return "TRANSFERRED_CLEARED";
  if(method==="CHEQUE"&&action==="TRANSFER_BOUNCE"&&status==="TRANSFERRED")return "BOUNCED";
  if(action==="CLEAR"&&status==="REGISTERED")return "CLEARED";
  if(action==="BOUNCE"&&method==="CHEQUE"&&status==="REGISTERED")return "BOUNCED";
  if(action==="VOID"&&!approved&&status==="REGISTERED")return "VOIDED";
  return bad("تغییر وضعیت مجاز نیست؛ ثبت وصول‌شده نیازمند فرآیند برگشت مستقل است.");
}

export function parseChequeEvidence(raw:unknown){
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return bad("فرم نامعتبر است.");
  const v=raw as Record<string,unknown>,keys=["quotationId","paymentId","revision","version","sayadId","issuerName"];
  if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))return bad("فیلدهای فرم نامعتبر است.");
  const base=parseSettlementDecision({quotationId:v.quotationId,paymentId:v.paymentId,revision:v.revision,version:v.version,action:"CLEAR",reason:"evidence"});
  const sayadId=text(v.sayadId,16,false),issuerName=text(v.issuerName,200,false);
  if(sayadId&&!/^\d{16}$/.test(sayadId))return bad("شناسه صیادی باید ۱۶ رقم باشد.");
  return {quotationId:base.quotationId,paymentId:settlementId(v.paymentId),revision:base.revision,version:base.version,sayadId:sayadId||null,issuerName:issuerName||null};
}
export const CHEQUE_IMAGE_LIMIT=350*1024;
export function validateChequeImage(side:unknown,mime:unknown,content:Uint8Array){
  if(side!=="FRONT"&&side!=="BACK")return bad("سمت تصویر نامعتبر است.");
  if(content.length<12||content.length>CHEQUE_IMAGE_LIMIT)return bad("حجم هر تصویر باید حداکثر ۳۵۰ کیلوبایت باشد.");
  const jpeg=content[0]===255&&content[1]===216&&content[2]===255&&content[content.length-2]===255&&content[content.length-1]===217;
  const png=[137,80,78,71,13,10,26,10].every((v,i)=>content[i]===v)&&[73,69,78,68,174,66,96,130].every((v,i)=>content[content.length-8+i]===v);
  if(!((mime==="image/jpeg"&&jpeg)||(mime==="image/png"&&png)))return bad("فقط تصویر JPEG یا PNG معتبر مجاز است.");
  // Bound decoded dimensions before the browser sees untrusted image data.
  const view=new DataView(content.buffer,content.byteOffset,content.byteLength);
  let width=0,height=0;
  if(png&&mime==="image/png"&&content.length>=33&&view.getUint32(8)===13&&view.getUint32(12)===0x49484452){width=view.getUint32(16);height=view.getUint32(20);}
  if(jpeg&&mime==="image/jpeg"){
    const sof=new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
    let offset=2;
    while(offset<content.length-4){
      if(content[offset++]!==255)break;
      while(offset<content.length&&content[offset]===255)offset++;
      const marker=content[offset++];
      if(marker===0xda||marker===0xd9||offset+2>content.length)break;
      const length=view.getUint16(offset);if(length<2||offset+length>content.length)break;
      if(sof.has(marker)&&length>=8){height=view.getUint16(offset+3);width=view.getUint16(offset+5);break;}
      offset+=length;
    }
  }
  if(width<1||height<1||width>6000||height>6000||width*height>16000000)return bad("ابعاد تصویر نامعتبر یا بیش از حد مجاز است.");
  return {side,mime:mime as "image/jpeg"|"image/png",content};
}
export function chequeDueStage(due:string,today:string){
  const days=(Date.parse(day(due))-Date.parse(day(today)))/86400000;
  return days<0?"OVERDUE":days===0?"TODAY":days<=1?"ONE":days<=3?"THREE":days<=7?"SEVEN":null;
}
