/** Shared transport contract, no database or permission decisions. */
export const REVIEW_BATCH_SIZE = 10;
const id = (x: unknown): x is string => typeof x === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(x);
const key = (x: unknown): x is string => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
const natural = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
const object = (x:unknown):Record<string,unknown> => {if(!x||typeof x!=="object"||Array.isArray(x))throw Error("پاسخ یا درخواست نامعتبر است.");return x as Record<string,unknown>;};
export type ReviewBatchInput = {periodId:string;revision:number;entries:{employeeUserId:string;evidenceKey:string}[]};
export type ReviewBatchMetrics = {required:number;compensated:number;remainingDeficit:number;approvedOvertime:number;paidPresence:number};
export type ReviewBatchRow = {employeeUserId:string;fullName:string;personnelCode:string|null;state:"READY"|"SAVED"|"STALE"|"BLOCKED"|"SELF_REVIEW";message:string|null;evidenceKey:string|null;metrics:ReviewBatchMetrics|null;snapshotId:string|null};
export type ReviewBatchPage = {periodId:string;revision:number;periodStatus:string;reviewOnly:true;payrollIntegrated:false;canClose:false;page:number;pageSize:number;total:number;rows:ReviewBatchRow[]};
export function parseReviewBatchInput(raw:unknown):ReviewBatchInput {
  const r=object(raw);
  if(Object.keys(r).sort().join(",")!=="entries,periodId,revision"||!id(r.periodId)||!natural(r.revision)||r.revision<1||r.revision>=2147483647||!Array.isArray(r.entries)||r.entries.length<1||r.entries.length>REVIEW_BATCH_SIZE)throw Error("درخواست گروهی نامعتبر است.");
  const entries=r.entries.map(value=>{const x=object(value);if(Object.keys(x).sort().join(",")!=="employeeUserId,evidenceKey"||!id(x.employeeUserId)||!key(x.evidenceKey))throw Error("شواهد کارمند نامعتبر است.");return {employeeUserId:x.employeeUserId,evidenceKey:x.evidenceKey};});
  if(new Set(entries.map(x=>x.employeeUserId)).size!==entries.length)throw Error("کارمند تکراری است.");
  return {periodId:r.periodId,revision:r.revision,entries:entries.sort((a,b)=>a.employeeUserId<b.employeeUserId?-1:a.employeeUserId>b.employeeUserId?1:0)};
}
export function parseReviewBatchPage(raw:unknown,periodId:string,revision:number,page:number):ReviewBatchPage {
  const r=object(raw);
  if(r.periodId!==periodId||r.revision!==revision||r.reviewOnly!==true||r.payrollIntegrated!==false||r.canClose!==false||typeof r.periodStatus!=="string"||r.page!==page||r.pageSize!==REVIEW_BATCH_SIZE||!natural(r.total)||!Array.isArray(r.rows)||r.rows.length!==Math.max(0,Math.min(REVIEW_BATCH_SIZE,r.total-(page-1)*REVIEW_BATCH_SIZE)))throw Error("پاسخ متعلق به دوره جاری نیست.");
  const seen=new Set<string>();
  for(const v of r.rows){const x=object(v);if(!id(x.employeeUserId)||seen.has(x.employeeUserId)||typeof x.fullName!=="string"||(x.personnelCode!==null&&typeof x.personnelCode!=="string")||!['READY','SAVED','STALE','BLOCKED','SELF_REVIEW'].includes(String(x.state))||(x.message!==null&&typeof x.message!=="string"))throw Error("ردیف نامعتبر است.");seen.add(x.employeeUserId);
    const eligible=['READY','SAVED','STALE'].includes(String(x.state));
    if(eligible){const m=object(x.metrics);if(!["OPEN","REOPENED"].includes(r.periodStatus)||!key(x.evidenceKey)||!['required','compensated','remainingDeficit','approvedOvertime','paidPresence'].every(k=>natural(m[k]))||(x.state==='READY'?x.snapshotId!==null:!id(x.snapshotId)))throw Error("شواهد ردیف نامعتبر است.");}
    else if(x.evidenceKey!==null||x.metrics!==null||x.snapshotId!==null)throw Error("ردیف غیرمجاز است.");
  }
  return r as unknown as ReviewBatchPage;
}
export function parseReviewBatchReceipt(raw:unknown,input:ReviewBatchInput):void {
  const r=object(raw);
  if(r.periodId!==input.periodId||r.revision!==input.revision||r.reviewOnly!==true||r.payrollIntegrated!==false||!Array.isArray(r.rows)||r.rows.length!==input.entries.length)throw Error("رسید ثبت معتبر نیست.");
  const expected=new Map(input.entries.map(e=>[e.employeeUserId,e.evidenceKey]));
  for(const v of r.rows){const x=object(v);if(!id(x.employeeUserId)||!expected.has(x.employeeUserId)||x.evidenceKey!==expected.get(x.employeeUserId)||!id(x.snapshotId))throw Error("رسید ثبت معتبر نیست.");expected.delete(x.employeeUserId);}
}

export type PeriodReviewReadiness={periodId:string;revision:number;periodStatus:string;asOf:string;total:number;counts:Record<ReviewBatchRow["state"],number>;allCurrent:boolean;reviewOnly:true;payrollIntegrated:false;canClose:false};
export function parsePeriodReviewReadiness(raw:unknown,periodId:string,revision:number):PeriodReviewReadiness{
  const r=object(raw),counts=object(r.counts),states=["READY","SAVED","STALE","BLOCKED","SELF_REVIEW"] as const;
  if(r.periodId!==periodId||r.revision!==revision||typeof r.periodStatus!=="string"||typeof r.asOf!=="string"||!Number.isFinite(Date.parse(r.asOf))||!natural(r.total)||r.total>100||r.reviewOnly!==true||r.payrollIntegrated!==false||r.canClose!==false||typeof r.allCurrent!=="boolean"||Object.keys(counts).length!==states.length||!states.every(k=>natural(counts[k])))throw Error("پاسخ بررسی کل دوره نامعتبر است.");
  const c=counts as PeriodReviewReadiness["counts"];
  if(states.reduce((n,k)=>n+c[k],0)!==r.total||r.allCurrent!==(r.total>0&&c.SAVED===r.total&&["OPEN","REOPENED"].includes(r.periodStatus)))throw Error("شمارش وضعیت کارکنان نامعتبر است.");
  return r as unknown as PeriodReviewReadiness;
}
