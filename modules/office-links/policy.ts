export const RECORD_KINDS = ['WORK_ORDER','SALES_ORDER','PURCHASE_REQUEST','MAINTENANCE','PERSONNEL','QUALITY_INSPECTION'] as const;
export type RecordKind = typeof RECORD_KINDS[number];
export type Parent = {type:'letter'|'task';id:string;scope:'mine'|'oversight'};
export const RECORD_LABELS: Record<RecordKind,string> = {WORK_ORDER:'دستور تولید',SALES_ORDER:'سفارش فروش',PURCHASE_REQUEST:'درخواست خرید',MAINTENANCE:'پرونده تعمیرات',PERSONNEL:'پرونده پرسنلی',QUALITY_INSPECTION:'بازرسی کنترل کیفیت'};
export const RECORD_GRANTS: Record<RecordKind,readonly string[]> = {
  WORK_ORDER:['production.work_order.view'], SALES_ORDER:['sales.sales_order.view'],
  PURCHASE_REQUEST:['warehouse.stock.view','items.items.view','warehouse.purchase_request.view'],
  MAINTENANCE:['production.work_order.view','production.maintenance.view'],
  PERSONNEL:['hr.personnel.view'], QUALITY_INSPECTION:['production.work_order.view','production.quality.approve'],
};
export class LinkError extends Error { constructor(message:string,public statusCode=400){super(message);} }
function invalid():never {throw new LinkError('ورودی ارتباط نامعتبر است.');}
function id(v:unknown):string {if(typeof v!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(v))invalid();return v;}
function kind(v:unknown):RecordKind {if(typeof v!=='string'||!RECORD_KINDS.includes(v as RecordKind))invalid();return v as RecordKind;}
function parent(o:Record<string,unknown>):Parent {if(o.type!=='letter'&&o.type!=='task')invalid();if(o.scope!=='mine'&&o.scope!=='oversight')invalid();return {type:o.type,id:id(o.id),scope:o.scope};}
export function parseLinkQuery(q:URLSearchParams){for(const k of q.keys())if(!['type','id','scope','kind','q'].includes(k)||q.getAll(k).length!==1)invalid();const p=parent({type:q.get('type'),id:q.get('id'),scope:q.get('scope')??'mine'});const raw=q.get('q')??'';if(raw.length>100||/[\x00-\x1f\x7f]/.test(raw))invalid();const k=q.has('kind')?kind(q.get('kind')):null;if(raw&&!k)invalid();return {parent:p,kind:k,q:raw.trim()};}
export function parseLinkCommand(raw:unknown){if(!raw||typeof raw!=='object'||Array.isArray(raw))invalid();const o=raw as Record<string,unknown>;if(Object.keys(o).some(k=>!['type','id','scope','kind','recordId'].includes(k)))invalid();const p=parent(o);if(p.scope!=='mine')invalid();return {parent:p,kind:kind(o.kind),recordId:id(o.recordId)};}
export function recordHref(kind:RecordKind,id:string):string|null {const safe=encodeURIComponent(id);switch(kind){case 'SALES_ORDER':return `/sales/orders?stage=ALL&id=${safe}`;case 'PURCHASE_REQUEST':return `/warehouse/purchase-requests?status=ALL&requestId=${safe}`;case 'MAINTENANCE':return `/production/maintenance?status=ALL&ticketId=${safe}`;case 'PERSONNEL':return `/hr/personnel/${safe}`;default:return null;}}
