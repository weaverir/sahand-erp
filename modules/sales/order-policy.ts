export const SALES_VIEW = "sales.sales_order.view";
export const PRODUCTION_VIEW = "production.sales_review.view";
export const PRODUCTION_DECIDE = "production.sales_review.approve";
export const stages = ["SALES_PENDING", "SALES_REJECTED", "PRODUCTION_PENDING", "SCHEDULE_PROPOSED", "PRODUCTION_RETURNED"] as const;
export type Stage = typeof stages[number];
export type Desk = "sales" | "production";
export class DeskError extends Error {
  constructor(message: string, readonly statusCode = 409) { super(message); }
}
const bad = (message: string): never => { throw new DeskError(message, 400); };
function object(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return bad("اطلاعات نامعتبر است.");
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some(k => !keys.includes(k))) return bad("فیلد ناشناخته است.");
  return row;
}
function text(value: unknown, max: number, min = 1): string {
  if (typeof value !== "string" || value.trim().length < min || value.trim().length > max || /[\x00-\x1f\x7f]/.test(value)) return bad("متن یا کد نامعتبر است.");
  return value.trim();
}
export function decimal(value: unknown, allowZero = false): string {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,13})(\.\d{1,4})?$/.test(value)) return bad("مقدار عددی نامعتبر است.");
  const [whole, fraction = ""] = value.split(".");
  const normalized = whole + (fraction.replace(/0+$/, "") ? "." + fraction.replace(/0+$/, "") : "");
  if (!allowZero && normalized === "0") return bad("تعداد باید مثبت باشد.");
  return normalized;
}
export function validateQuantity(value: string, unit: string) {
  const q = decimal(value);
  if (["PIECE", "BOX", "ROLL", "SET"].includes(unit) && q.includes(".")) return bad("مقدار کالای شمارشی باید صحیح باشد.");
  if (!["PIECE", "BOX", "ROLL", "SET", "METER", "KILOGRAM", "GRAM", "LITER"].includes(unit)) return bad("واحد کالا نامعتبر است.");
  return q;
}
function date(value: unknown): string {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\d$/.test(value)) return bad("تاریخ میلادی معتبر لازم است.");
  const d = new Date(value + "T00:00:00.000Z");
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== value) return bad("تاریخ نامعتبر است.");
  return value;
}
export type Decision = {action:"SALES_APPROVE"|"SALES_REJECT"|"PROPOSE"|"RETURN";orderId:string;revision:number;note:string;start:string|null;delivery:string|null};
export type Intake = {action:"CREATE";reference:string;customerCode:string;requestedDate:string;lines:{sku:string;quantity:string;unitPrice:string}[]};
export function parseCommand(raw:unknown): Intake|Decision {
  const common=object(raw,["action","reference","customerCode","requestedDate","lines","orderId","revision","note","start","delivery"]);
  if(common.action==="CREATE") {
    const v=object(raw,["action","reference","customerCode","requestedDate","lines"]);
    const reference=text(v.reference,80);
    if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(reference))return bad("مرجع سفارش باید لاتین و بدون فاصله باشد.");
    if(!Array.isArray(v.lines)||v.lines.length<1||v.lines.length>10)return bad("۱ تا ۱۰ ردیف کالا لازم است.");
    const lines=v.lines.map(rawLine=>{const line=object(rawLine,["sku","quantity","unitPrice"]);return {sku:text(line.sku,128),quantity:decimal(line.quantity),unitPrice:decimal(line.unitPrice)};});
    if(new Set(lines.map(l=>l.sku)).size!==lines.length)return bad("کالای تکراری در سفارش.");
    return {action:"CREATE",reference,customerCode:text(v.customerCode,128),requestedDate:date(v.requestedDate),lines};
  }
  const v=object(raw,["action","orderId","revision","note","start","delivery"]);
  if(v.action!=="SALES_APPROVE"&&v.action!=="SALES_REJECT"&&v.action!=="PROPOSE"&&v.action!=="RETURN")return bad("عملیات نامعتبر است.");
  if(typeof v.revision!=="number"||!Number.isInteger(v.revision)||v.revision<1||v.revision>2)return bad("نسخه نامعتبر است.");
  const start=v.action==="PROPOSE"?date(v.start):null,delivery=v.action==="PROPOSE"?date(v.delivery):null;
  if(v.action!=="PROPOSE"&&(v.start!==undefined||v.delivery!==undefined))return bad("تاریخ برای این اقدام مجاز نیست.");
  if(start&&delivery&&start>delivery)return bad("موعد تحویل نباید قبل از شروع باشد.");
  return {action:v.action,orderId:text(v.orderId,128),revision:v.revision,note:text(v.note,1000,3),start,delivery};
}
export function decide(desk:Desk,current:{stage:Stage;revision:number;createdByUserId:string;salesActorId:string|null},cmd:Decision,actor:string,today:string):Stage {
  if(current.revision!==cmd.revision)throw new DeskError("سفارش تغییر کرده؛ صفحه را تازه کنید.");
  if(desk==="sales") {
    if(current.stage!=="SALES_PENDING"||!['SALES_APPROVE','SALES_REJECT'].includes(cmd.action))throw new DeskError("اقدام فروش در این مرحله مجاز نیست.");
    if(current.createdByUserId===actor)throw new DeskError("تأیید یا رد باید توسط کاربر مستقل فروش انجام شود.",403);
    return cmd.action==="SALES_APPROVE"?"PRODUCTION_PENDING":"SALES_REJECTED";
  }
  if(current.stage!=="PRODUCTION_PENDING"||!['PROPOSE','RETURN'].includes(cmd.action))throw new DeskError("سفارش در انتظار بررسی تولید نیست.");
  if(!current.salesActorId||current.salesActorId===actor||current.createdByUserId===actor)throw new DeskError("بررسی تولید باید مستقل از ثبت و تصمیم فروش باشد.",403);
  if(cmd.action==="PROPOSE"&&(!cmd.start||!cmd.delivery||cmd.start<today))throw new DeskError("شروع پیشنهادی نباید در گذشته باشد.",400);
  return cmd.action==="PROPOSE"?"SCHEDULE_PROPOSED":"PRODUCTION_RETURNED";
}
export function parseQuery(desk:Desk,p:URLSearchParams){
  const keys=[...p.keys()];if(keys.some(k=>!['stage','q','page','id'].includes(k))||new Set(keys).size!==keys.length)return bad("فیلتر نامعتبر است.");
  const stage=p.get('stage')??(desk==='sales'?'SALES_PENDING':'PRODUCTION_PENDING');
  if(stage!=='ALL'&&!stages.includes(stage as Stage))return bad("وضعیت نامعتبر است.");
  if(desk==='production'&&['SALES_PENDING','SALES_REJECTED'].includes(stage))return bad("وضعیت نامعتبر است.");
  const page=p.get('page')??'1';if(!/^[1-9]\d{0,2}$/.test(page)||Number(page)>200)return bad("صفحه نامعتبر است.");
  return {stage:stage as Stage|'ALL',q:p.get('q')?.trim()?text(p.get('q'),100):'',page:Number(page),id:p.has('id')?text(p.get('id'),128):null};
}
export function parseCatalogQuery(p:URLSearchParams){
  const keys=[...p.keys()];if(keys.length!==2||!keys.includes('kind')||!keys.includes('q'))return bad('فیلتر نامعتبر است.');
  const kind=p.get('kind');if(kind!=='customer'&&kind!=='product')return bad('نوع جست‌وجو نامعتبر است.');
  return {kind:kind as 'customer'|'product',q:text(p.get('q'),100,2)};
}

/** Only historical totals are exposed in the sales desk, not stock details or internal evidence. */
export function initialKitCoverage(evidence:unknown){
  if(!evidence||typeof evidence!=='object'||Array.isArray(evidence))return null;
  const e=evidence as Record<string,unknown>,total=e.kitCount,prepared=e.preparedKitCount===undefined?total:e.preparedKitCount;
  if(typeof total!=='number'||typeof prepared!=='number'||!Number.isSafeInteger(total)||!Number.isSafeInteger(prepared)||total<1||prepared<0||(prepared===0&&e.reservationMode!=='RESERVE_AVAILABLE')||prepared>total)return null;
  return {total,prepared,partial:prepared<total};
}

/** Initial historical allocation only; no live stock promise. No internal batch IDs exposed to sales. */
export function initialFinishedAllocation(evidence:unknown){
  if(!evidence||typeof evidence!=='object'||Array.isArray(evidence))return null;
  const rows=(evidence as Record<string,unknown>).finishedAllocation;
  if(!Array.isArray(rows)||!rows.length||rows.length>10)return null;
  const result:{lineId:string;requested:string;allocated:string;toProduce:string}[]=[];
  const ids=new Set<string>();
  for(const value of rows){
    if(!value||typeof value!=='object'||Array.isArray(value))return null;
    const {lineId,requested,allocated,toProduce}=value as Record<string,unknown>;
    if(typeof lineId!=='string'||!lineId||ids.has(lineId)||typeof requested!=='string'||typeof allocated!=='string'||typeof toProduce!=='string')return null;
    if(![requested,allocated,toProduce].every(s=>/^(0|[1-9][0-9]{0,13})$/.test(s))||BigInt(requested)<=BigInt(0)||BigInt(allocated)+BigInt(toProduce)!==BigInt(requested))return null;
    ids.add(lineId);result.push({lineId,requested,allocated,toProduce});
  }
  return result;
}

/** Historical count written atomically with the initial release; old releases have no evidence. */
export function initialSupplyCount(evidence:unknown){
  if(!evidence||typeof evidence!=='object'||Array.isArray(evidence))return null;
  const value=(evidence as Record<string,unknown>).supplyRequestCount;
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=200?value:null;
}

/** Commercial projection of recorded APS dates only. Never a live delivery promise. */
export type TimelineBaseline={firstAt:Date;finishAt:Date;approvedAt:Date;revokedAt:Date|null;evidence:unknown};
export type TimelineOrder={id:string;orderNumber:string;salesOrderLineId:string|null;plannedQuantity:string;status:string;itemId:string;bomVersionId:string;routingVersionId:string;apsBaselines:TimelineBaseline[]};
type TimelineLine={id:string;itemId:string;quantity:string;unit:string};
type TimelineState='INVALID'|'NO_PRODUCTION'|'INCOMPLETE'|'RECORDED'|'CONDITIONAL'|'REVIEW_REQUIRED';
export type TimelineChange={kind:'FIRST_APPROVAL'|'WITHDRAWN'|'LATER'|'EARLIER'|'REVISED'|'HISTORY_INVALID';previousFinish:string|null;previousFirst:string|null;previousRevokedAt:string|null;previousConditional:boolean|null;startChanged:boolean;materialBasisChanged:boolean;deltaMs:number|null};
type TimelineRow={change:TimelineChange|null;first:string|null;lineId:string;toProduce:string;state:'NO_PRODUCTION'|'NO_BASELINE'|'REVOKED'|'RECORDED'|'CONDITIONAL'|'REVIEW_REQUIRED';finish:string|null;approvedAt:string|null;revokedAt:string|null};
export type ProductionTimeline={state:TimelineState;checkedAt:string;plannedFinish:string|null;lines:TimelineRow[]};
function timelineRecord(value:unknown):Record<string,unknown>|null{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;}
function timelineQuantity(value:unknown):string|null{
  if(typeof value!=='string'||!/^(0|[1-9]\d{0,13})(\.0{1,4})?$/.test(value))return null;
  return value.split('.')[0];
}
function timelineInstant(d:Date|null):string|null{return d instanceof Date&&Number.isFinite(+d)?d.toISOString():null;}
type BaselineIdentity={id:string;orderNumber:string};
function validatedTimelineBaseline(b:TimelineBaseline,o:BaselineIdentity,toProduce:string,checkedAt:string){
  const approved=timelineInstant(b.approvedAt),first=timelineInstant(b.firstAt),finish=timelineInstant(b.finishAt),revoked=timelineInstant(b.revokedAt),be=timelineRecord(b.evidence);
  if(!approved||!first||!finish||approved>=first||first>=finish||approved>checkedAt||!be||be.version!==1||be.orderId!==o.id||be.orderNumber!==o.orderNumber||timelineQuantity(be.plannedQuantity)!==toProduce||be.first!==first||be.finish!==finish||(be.state!=='COMPLETE_SCENARIO'&&be.state!=='CONDITIONAL_SCENARIO')||(be.scope!=='orders'&&be.scope!=='reserved')||(be.state==='CONDITIONAL_SCENARIO'&&be.scope!=='reserved')||(b.revokedAt!==null&&(!revoked||revoked<approved||revoked>checkedAt)))return null;
  return {approved,first,finish,revoked,conditional:be.state==='CONDITIONAL_SCENARIO'};
}
type ValidatedTimelineBaseline=NonNullable<ReturnType<typeof validatedTimelineBaseline>>;
function compareTimelineBaseline(current:ValidatedTimelineBaseline,history:readonly TimelineBaseline[],o:BaselineIdentity,toProduce:string,checkedAt:string):TimelineChange{
  const empty={previousFinish:null,previousFirst:null,previousRevokedAt:null,previousConditional:null,startChanged:false,materialBasisChanged:false,deltaMs:null};
  if(current.revoked)return {...empty,kind:'WITHDRAWN',previousFinish:current.finish,previousFirst:current.first,previousRevokedAt:current.revoked,previousConditional:current.conditional};
  if(!history.length)return {...empty,kind:'FIRST_APPROVAL'};
  const prior=history.length===1?validatedTimelineBaseline(history[0],o,toProduce,checkedAt):null;
  // Compare only the immediately preceding revoked version. Corrupt history cannot manufacture a change.
  if(!prior||!prior.revoked||prior.approved>=current.approved||prior.revoked>current.approved)return {...empty,kind:'HISTORY_INVALID'};
  const deltaMs=Date.parse(current.finish)-Date.parse(prior.finish);
  return {kind:deltaMs>0?'LATER':deltaMs<0?'EARLIER':'REVISED',previousFinish:prior.finish,previousFirst:prior.first,previousRevokedAt:prior.revoked,previousConditional:prior.conditional,startChanged:prior.first!==current.first,materialBasisChanged:prior.conditional!==current.conditional,deltaMs};
}

export function summarizeProductionTimeline(evidence:unknown,lines:readonly TimelineLine[],orders:readonly TimelineOrder[],salesStatus:string,now:Date):ProductionTimeline{
  const checkedAt=now.toISOString();
  const invalid:ProductionTimeline={state:'INVALID',checkedAt,plannedFinish:null,lines:[]};
  const e=timelineRecord(evidence);
  if(!e||!Array.isArray(e.orders)||e.orders.length>10||lines.length<1||lines.length>10||orders.length>10||!['CONFIRMED','IN_PRODUCTION','PARTIALLY_DELIVERED','DELIVERED'].includes(salesStatus))return invalid;
  const finished=initialFinishedAllocation(e);
  if(Object.hasOwn(e,'finishedAllocation')&&(!finished||finished.length!==lines.length))return invalid;
  if(new Set(lines.map(l=>l.id)).size!==lines.length||new Set(orders.map(o=>o.id)).size!==orders.length)return invalid;
  const plan=new Map<string,Record<string,unknown>>();
  for(const raw of e.orders){const p=timelineRecord(raw);if(!p||typeof p.lineId!=='string'||plan.has(p.lineId)||!lines.some(l=>l.id===p.lineId))return invalid;plan.set(p.lineId,p);}
  const result:TimelineRow[]=[];
  let used=0;
  for(const line of lines){
    const requested=timelineQuantity(line.quantity),f=finished?.find(x=>x.lineId===line.id);
    if(line.unit!=='PIECE'||!requested||requested==='0'||(finished&&(!f||f.requested!==requested)))return invalid;
    const toProduce=f?.toProduce??requested,p=plan.get(line.id),matches=orders.filter(o=>o.salesOrderLineId===line.id);
    const row:TimelineRow={change:null,first:null,lineId:line.id,toProduce,state:'NO_BASELINE',finish:null,approvedAt:null,revokedAt:null};
    if(toProduce==='0'){if(p||matches.length)return invalid;result.push({...row,state:'NO_PRODUCTION'});continue;}
    if(!p||matches.length!==1||timelineQuantity(p.quantity)!==toProduce)return invalid;
    const o=matches[0];used++;
    if(o.itemId!==line.itemId||o.orderNumber!==p.orderNumber||o.bomVersionId!==p.bomVersionId||o.routingVersionId!==p.routingVersionId||timelineQuantity(o.plannedQuantity)!==toProduce||o.apsBaselines.length>2)return invalid;
    const active=o.apsBaselines.filter(b=>b.revokedAt===null);
    if(active.length>1)return invalid;
    const b=active[0]??o.apsBaselines[0];
    if(!b){result.push(row);continue;}
    const current=validatedTimelineBaseline(b,o,toProduce,checkedAt);
    if(!current)return invalid;
    const {approved,first,finish,revoked,conditional}=current;
    row.first=first;row.approvedAt=approved;row.finish=finish;row.revokedAt=revoked;
    row.state=revoked?'REVOKED':!['RELEASED','IN_PROGRESS'].includes(o.status)||checkedAt>=first||salesStatus==='DELIVERED'?'REVIEW_REQUIRED':conditional?'CONDITIONAL':'RECORDED';
    row.change=compareTimelineBaseline(current, o.apsBaselines.filter(x=>x!==b),o,toProduce,checkedAt);
    result.push(row);
  }
  if(used!==orders.length||used!==plan.size)return invalid;
  const production=result.filter(r=>r.toProduce!=='0');
  const state:TimelineState=!production.length?'NO_PRODUCTION':production.some(r=>r.state==='REVIEW_REQUIRED')?'REVIEW_REQUIRED':production.some(r=>r.state==='NO_BASELINE'||r.state==='REVOKED')?'INCOMPLETE':production.some(r=>r.state==='CONDITIONAL')?'CONDITIONAL':'RECORDED';
  const plannedFinish=state==='RECORDED'||state==='CONDITIONAL'?production.reduce<string|null>((latest,r)=>r.finish&&(!latest||r.finish>latest)?r.finish:latest,null):null;
  return {state,checkedAt,plannedFinish,lines:result};
}

/** A bounded event feed from stored versions, not a claim of current capacity or delivery. */
export const TIMELINE_EVENT_LIMIT=30;
export type TimelineEventSource=TimelineBaseline&{id:string;workOrder:{id:string;orderNumber:string;plannedQuantity:string;salesOrderLine:{salesOrderId:string;item:{name:string;sku:string};salesOrder:{id:string;orderNumber:string}}|null}};
export type TimelineEvent={kind:'APPROVED'|'REVOKED';orderId:string;orderNumber:string;product:string;sku:string;occurredAt:string;recordedFinish:string;conditional:boolean};
export function recentTimelineEventEntries(approvals:readonly TimelineEventSource[],revocations:readonly TimelineEventSource[],now:Date){
  const checkedAt=now.toISOString();
  if(approvals.length>TIMELINE_EVENT_LIMIT+1||revocations.length>TIMELINE_EVENT_LIMIT+1)throw new DeskError('تعداد رخدادها بیش از سقف بررسی است.');
  const events:{key:string;baselineId:string;event:TimelineEvent}[]=[];
  let invalidCount=0;
  function collect(rows:readonly TimelineEventSource[],kind:TimelineEvent['kind']){
    const seen=new Set<string>();
    for(const row of rows){
      const o=row.workOrder,l=o.salesOrderLine,q=timelineQuantity(o.plannedQuantity);
      const b=q&&q!=='0'?validatedTimelineBaseline(row,o,q,checkedAt):null;
      const occurredAt=b?(kind==='APPROVED'?b.approved:b.revoked):null;
      if(!row.id||seen.has(row.id)||!l||!l.salesOrderId||l.salesOrderId!==l.salesOrder.id||!l.salesOrder.orderNumber||!l.item.name||!l.item.sku||!b||!occurredAt){invalidCount++;continue;}
      seen.add(row.id);
      events.push({key:kind+':'+row.id,baselineId:row.id,event:{kind,orderId:l.salesOrderId,orderNumber:l.salesOrder.orderNumber,product:l.item.name,sku:l.item.sku,occurredAt,recordedFinish:b.finish,conditional:b.conditional}});
    }
  }
  collect(approvals,'APPROVED');collect(revocations,'REVOKED');
  events.sort((a,b)=>b.event.occurredAt.localeCompare(a.event.occurredAt)||a.key.localeCompare(b.key));
  return {checkedAt,events:events.slice(0,TIMELINE_EVENT_LIMIT),hasMore:approvals.length>TIMELINE_EVENT_LIMIT||revocations.length>TIMELINE_EVENT_LIMIT||events.length>TIMELINE_EVENT_LIMIT,invalidCount};
}

export function recentTimelineEvents(approvals:readonly TimelineEventSource[],revocations:readonly TimelineEventSource[],now:Date){
  const data=recentTimelineEventEntries(approvals,revocations,now);
  return {...data,events:data.events.map(x=>x.event)};
}
