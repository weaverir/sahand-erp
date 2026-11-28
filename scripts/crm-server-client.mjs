// Reference server-side client for the independent CRM. Never import in browser code.
import { URL } from 'node:url';
const referencePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const stages = new Set(['SALES_PENDING','SALES_REJECTED','PRODUCTION_PENDING','SCHEDULE_PROPOSED','PRODUCTION_RETURNED']);
const orderStates = new Set(['DRAFT','CONFIRMED','IN_PRODUCTION','PARTIALLY_DELIVERED','DELIVERED','CANCELLED','DISPATCHED']);
const planStates = new Set(['INVALID','NO_PRODUCTION','INCOMPLETE','RECORDED','CONDITIONAL','REVIEW_REQUIRED']);
const units = new Set(['PIECE','METER','KILOGRAM','GRAM','LITER','BOX','ROLL','SET']);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const code = v => typeof v === 'string' && v.length > 0 && v.length <= 128 && v.trim() === v && !/[\x00-\x1f\x7f]/.test(v);
const instant = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const date = v => typeof v === 'string' && /^20\d\d-\d\d-\d\d$/.test(v) && instant(v+'T00:00:00.000Z');
const nullable = (v, check) => v === null || check(v);
export class CrmGatewayError extends Error {
  constructor(kind, status = null) { super('ERP CRM gateway: '+kind); this.name='CrmGatewayError'; this.kind=kind; this.status=status; }
}
function invalid() { throw new CrmGatewayError('INVALID_RESPONSE'); }
function ref(v) { if(typeof v !== 'string' || !referencePattern.test(v)) throw new TypeError('Invalid externalReference'); return v; }
function projectStatus(d, reference) {
  if(!object(d) || d.externalReference !== reference || d.orderNumber !== 'CRM-'+reference || !stages.has(d.stage) || !Number.isSafeInteger(d.revision) || d.revision<1 || !orderStates.has(d.orderStatus) || !nullable(d.requestedDate,date) || !nullable(d.proposedStart,date) || !nullable(d.proposedDelivery,date) || !nullable(d.productionReleasedAt,instant) || !nullable(d.productionPlanState,v=>planStates.has(v)) || !nullable(d.recordedProductionFinish,instant) || d.confirmedCustomerDelivery !== null || !instant(d.checkedAt)) invalid();
  const hasFinish = ['RECORDED','CONDITIONAL'].includes(d.productionPlanState);
  if(hasFinish !== (d.recordedProductionFinish !== null) || (d.orderStatus==='DISPATCHED' && (d.productionPlanState!==null || d.recordedProductionFinish!==null))) invalid();
  return {externalReference:d.externalReference,orderNumber:d.orderNumber,stage:d.stage,revision:d.revision,orderStatus:d.orderStatus,requestedDate:d.requestedDate,proposedStart:d.proposedStart,proposedDelivery:d.proposedDelivery,productionReleasedAt:d.productionReleasedAt,productionPlanState:d.productionPlanState,recordedProductionFinish:d.recordedProductionFinish,confirmedCustomerDelivery:null,checkedAt:d.checkedAt};
}
// Compare all customer-safe commercial values, NOT just the desk revision.
export function commercialStatusChanged(previous, next) {
  if(!previous) return true;
  return Object.keys(next).some(k => k !== 'checkedAt' && previous[k] !== next[k]);
}
export function createCrmServerClient({baseUrl, token, timeoutMs=10000, fetchImpl=globalThis.fetch, allowLocalHttp=false}) {
  const base = new URL(baseUrl);
  if(base.username || base.password || base.pathname !== '/' || base.search || base.hash || (base.protocol !== 'https:' && !(allowLocalHttp && base.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(base.hostname)))) throw new TypeError('ERP origin must use HTTPS (local test HTTP is opt-in)');
  if(typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || !Number.isSafeInteger(timeoutMs) || timeoutMs<100 || timeoutMs>60000 || typeof fetchImpl!=='function') throw new TypeError('Invalid ERP client configuration');
  async function request(path, params, body) {
    const url=new URL('/api/integrations/crm/'+path,base);
    if(params) url.search=new URLSearchParams(params).toString();
    const headers={authorization:'Bearer '+token,accept:'application/json'};
    const init={method:body===undefined?'GET':'POST',headers,redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(timeoutMs)};
    if(body!==undefined){headers['content-type']='application/json';init.body=JSON.stringify(body);if(Buffer.byteLength(init.body)>8192)throw new TypeError('Order payload exceeds 8192 bytes');}
    let response;
    try { response=await fetchImpl(url,init); } catch { throw new CrmGatewayError('TRANSPORT'); }
    if(!response.ok) throw new CrmGatewayError('HTTP',response.status);
    let envelope;
    try { envelope=await response.json(); } catch { invalid(); }
    if(!object(envelope) || envelope.success!==true || !object(envelope.data)) invalid();
    return {data:envelope.data,status:response.status};
  }
  return Object.freeze({
    async submitOrder(order) {
      const reference=ref(order?.externalReference);
      const {data:d,status}=await request('orders',null,order);
      if(d.externalReference!==reference || d.orderNumber!=='CRM-'+reference || typeof d.replayed!=='boolean' || status!==(d.replayed?200:201)) invalid();
      return {externalReference:reference,orderNumber:d.orderNumber,replayed:d.replayed};
    },
    async readOrder(reference) {
      ref(reference); const {data}=await request('orders',{externalReference:reference}); return projectStatus(data,reference);
    },
    async validateCustomer(customerCode) {
      if(!code(customerCode))throw new TypeError('Invalid customer code');
      const {data:d}=await request('catalog',{kind:'customer',code:customerCode});
      if(d.kind!=='customer'||d.code!==customerCode||d.eligible!==true)invalid();
      return {code:d.code,eligible:true};
    },
    async listProducts({after=null,limit=50}={}) {
      if(!Number.isSafeInteger(limit)||limit<1||limit>100||!nullable(after,code))throw new TypeError('Invalid catalog page');
      const {data:d}=await request('catalog',{kind:'products',limit:String(limit),...(after===null?{}:{after})});
      if(d.kind!=='products'||!Array.isArray(d.products)||d.products.length>limit||!nullable(d.nextAfter,code))invalid();
      const products=d.products.map(p=>{if(!object(p)||!code(p.sku)||typeof p.name!=='string'||!units.has(p.unit))invalid();return {sku:p.sku,name:p.name,unit:p.unit};});
      if(new Set(products.map(p=>p.sku)).size!==products.length || products.some(p=>p.sku===after) || (d.nextAfter!==null&&(products.length!==limit||d.nextAfter!==products.at(-1)?.sku)))invalid();
      return {products,nextAfter:d.nextAfter};
    }
  });
}
