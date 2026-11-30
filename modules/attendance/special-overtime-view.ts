import type { MinuteInterval } from "./monthly-work-policy";
export type SpecialScope={periodId:string;employeeUserId:string;recordId:string;workDate:string;civilDate:string};
export type SpecialOption={recordId:string;workDate:string;civilDate:string;state:"UNDECIDED"|"RECORDED"|"STALE";dayKind:string|null;candidate:number|null;selected:number|null;night:number|null};
const id=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const day=(x:unknown):x is string=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const natural=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
const obj=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=="object"||Array.isArray(v))throw Error("اطلاعات ساعات ویژه معتبر نیست.");return v as Record<string,unknown>;};
const kind=(v:unknown):v is string=>typeof v==="string"&&["FRIDAY","OFFICIAL_HOLIDAY","REST_DAY","REGULAR"].includes(v);
function option(value:unknown,periodId:string,employeeUserId:string):SpecialOption{
  const r=obj(value);if(!id(r.recordId)||!day(r.workDate)||!day(r.civilDate)||(r.state!=="UNDECIDED"&&r.state!=="RECORDED"&&r.state!=="STALE"))throw Error("شناسه ساعات ویژه نامعتبر است.");
  const e=r.evidence===null?null:obj(r.evidence),d=r.decision===null?null:obj(r.decision);
  if(e){const s=obj(e.scope);if(s.periodId!==periodId||s.employeeUserId!==employeeUserId||s.recordId!==r.recordId||s.workDate!==r.workDate||e.civilDate!==r.civilDate||!kind(e.dayKind)||!natural(e.candidateMilliseconds)||(e.candidateMilliseconds===0&&!d))throw Error("شواهد نامعتبر است.");}
  if(d&&(d.periodId!==periodId||d.employeeUserId!==employeeUserId||d.recordId!==r.recordId||typeof d.workDate!=="string"||d.workDate.slice(0,10)!==r.workDate||typeof d.civilDate!=="string"||d.civilDate.slice(0,10)!==r.civilDate||!id(d.id)))throw Error("تصمیم نامعتبر است.");
  if(r.state==="UNDECIDED"&&(!e||d)||r.state==="STALE"&&!d||r.state==="RECORDED"&&(!e||!d||!natural(d.selectedMilliseconds)||!natural(d.selectedNightNetMilliseconds)||d.selectedNightNetMilliseconds>d.selectedMilliseconds||d.selectedMilliseconds>(e.candidateMilliseconds as number)||d.evidenceKey!==e.evidenceKey))throw Error("وضعیت نامعتبر است.");
  return {recordId:r.recordId,workDate:r.workDate,civilDate:r.civilDate,state:r.state,dayKind:e?e.dayKind as string:null,candidate:e?e.candidateMilliseconds as number:null,selected:r.state==="RECORDED"?d!.selectedMilliseconds as number:null,night:r.state==="RECORDED"?d!.selectedNightNetMilliseconds as number:null};
}
export function parseSpecialOptions(raw:unknown,periodId:string,employeeUserId:string):SpecialOption[]{const o=obj(raw);if(o.schemaVersion!==1||o.previewOnly!==true||!Array.isArray(o.rows)||o.rows.length>150)throw Error("فهرست ساعات ویژه نامعتبر است.");const rows=o.rows.map(r=>option(r,periodId,employeeUserId));const keys=rows.map(r=>`${r.recordId}:${r.civilDate}`);if(new Set(keys).size!==keys.length)throw Error("فهرست تکراری است.");return rows;}
export function parseSpecialBasis(raw:unknown,expected:SpecialScope){
  const b=obj(raw),s=obj(b.scope),r=obj(b.row);if(b.previewOnly!==true||Object.entries(expected).some(([k,v])=>s[k]!==v)||!natural(b.revision)||b.revision<1||typeof b.canDecide!=="boolean"||typeof b.periodStatus!=="string")throw Error("پاسخ تصمیم نامعتبر است.");
  const current=option(r,expected.periodId,expected.employeeUserId);if(current.recordId!==expected.recordId||current.workDate!==expected.workDate||current.civilDate!==expected.civilDate)throw Error("پاسخ متعلق به تاریخ دیگری است.");
  if(!b.canDecide)return {canDecide:false as const,current};
  const e=obj(r.evidence);if(current.state==="RECORDED"||!["OPEN","REOPENED","PENDING_REVIEW"].includes(b.periodStatus)||typeof e.evidenceKey!=="string"||! /^[a-f0-9]{64}$/.test(e.evidenceKey)||!Array.isArray(e.eligiblePaidIntervals)||(e.eligiblePaidIntervals.length===0&&current.candidate!==0)||e.eligiblePaidIntervals.length>100)throw Error("شواهد تصمیم نامعتبر است.");
  let total=0,last="";const intervals:MinuteInterval[]=e.eligiblePaidIntervals.map((v:unknown)=>{const x=obj(v);if(typeof x.startAt!=="string"||typeof x.endAt!=="string"||![x.startAt,x.endAt].every(t=>Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t)||x.startAt>=x.endAt||x.startAt<last)throw Error("بازه نامعتبر است.");last=x.endAt;total+=Date.parse(x.endAt)-Date.parse(x.startAt);return {startAt:x.startAt,endAt:x.endAt};});if(total!==current.candidate)throw Error("ظرفیت نامعتبر است.");
  return {canDecide:true as const,current,revision:b.revision,evidenceKey:e.evidenceKey,previousDecisionId:r.decision===null?null:obj(r.decision).id as string,intervals};
}
