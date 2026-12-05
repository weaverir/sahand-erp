/** Date-only estimates for material availability; never proof of stock. */
export const FORECAST_ENTITY = 'ProductionSupplyRequest';
export const FORECAST_ACTION = 'SUPPLY_ETA_ESTIMATE';
export class SupplyForecastError extends Error { constructor(message:string,public statusCode=400){super(message);} }
export function tehranDay(now:Date){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-');
}
export function validDay(v:unknown):v is string {
  if(typeof v!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(v))return false;
  const d=new Date(v+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v;
}
export type ForecastInput={requestId:string; expectedRevision:string|null; eta:string|null; note:string};
export function parseForecast(raw:unknown,now:Date):ForecastInput {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new SupplyForecastError('درخواست نامعتبر است.');
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).length!==4||!['requestId','expectedRevision','eta','note'].every(k=>Object.hasOwn(r,k)))throw new SupplyForecastError('فیلدهای درخواست نامعتبر است.');
  const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
  if(!id(r.requestId)||r.expectedRevision!==null&&!id(r.expectedRevision)||r.eta!==null&&(!validDay(r.eta)||r.eta<tehranDay(now))||typeof r.note!=='string'||r.note.length>500||!r.note.trim())throw new SupplyForecastError('تاریخ، شناسه یا توضیح نامعتبر است.');
  return {requestId:r.requestId,expectedRevision:r.expectedRevision as string|null,eta:r.eta as string|null,note:r.note.trim()};
}
export function dayDifference(requiredBy:string,eta:string){
  if(!validDay(requiredBy)||!validDay(eta))throw new SupplyForecastError('تاریخ نامعتبر است.',422);
  return (Date.parse(eta+'T00:00:00Z')-Date.parse(requiredBy+'T00:00:00Z'))/86400000;
}
export function forecastQuantity(value:unknown):bigint{
  if(typeof value!=='string')throw new SupplyForecastError('مقدار کسری نامعتبر است.',422);
  const m=/^(0|[1-9][0-9]{0,13})(?:\.([0-9]{1,4}))?$/.exec(value);
  if(!m)throw new SupplyForecastError('مقدار کسری نامعتبر است.',422);
  return BigInt(m[1])*BigInt(10000)+BigInt((m[2]??'').padEnd(4,'0'));
}
export function forecastState(requiredBy:string,eta:string|null,today:string,shortage:string,observedShortage?:string){
  if(!validDay(requiredBy)||!validDay(today)||eta!==null&&!validDay(eta))throw new SupplyForecastError('شواهد تأمین نامعتبر است.',422);
  const quantity=forecastQuantity(shortage);
  if(quantity===BigInt(0))return 'NO_SHORTAGE' as const;
  if(eta===null)return today>requiredBy?'NEED_OVERDUE' as const:'MISSING_ETA' as const;
  if(today>eta)return 'ETA_OVERDUE' as const;
  if(today>requiredBy)return 'NEED_OVERDUE' as const;
  if(observedShortage!==undefined&&quantity>forecastQuantity(observedShortage))return 'QUANTITY_CHANGED' as const;
  if(eta>requiredBy)return 'LATE' as const;
  if(eta===requiredBy)return 'SAME_DAY' as const;
  if(eta===today)return 'ETA_TODAY' as const;
  return 'EARLY' as const;
}
export const FORECAST_LABELS={NO_SHORTAGE:'کسری جاری احراز نشد',NEED_OVERDUE:'تاریخ نیاز گذشته است',MISSING_ETA:'زمان تأمین ثبت نشده',ETA_OVERDUE:'زمان احتمالی تأمین گذشته است',LATE:'تأمین پس از تاریخ نیاز',SAME_DAY:'تأمین در روز نیاز؛ بدون حاشیه زمانی',ETA_TODAY:'امروز موعد اعلامی تأمین است و کسری باقی است',QUANTITY_CHANGED:'کسری افزایش یافته؛ برآورد قبلی نیازمند بازبینی است',EARLY:'تأمین پیش از تاریخ نیاز (مشروط)'} as const;
