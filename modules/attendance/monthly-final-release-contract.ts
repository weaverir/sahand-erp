/** Exact worktime handoff, separate from payroll and the legacy period lock. */
const id=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const key=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<2147483647;
const obj=(x:unknown):Record<string,unknown>=>{if(!x||typeof x!=='object'||Array.isArray(x))throw Error('ساختار نسخه نهایی نامعتبر است.');return x as Record<string,unknown>;};
export type FinalReleaseEntry={employeeUserId:string;snapshotId:string;evidenceKey:string};
export type FinalReleaseBasis={schemaVersion:1;periodId:string;revision:number;entries:FinalReleaseEntry[]};
export type FinalReleaseInput={periodId:string;revision:number;evidenceKey:string;previousReleaseId:string|null};
export type FinalReleaseReceipt={releaseId:string;periodId:string;revision:number;evidenceKey:string;sequence:number;count:number;releasedAt:string;worktimeFinalized:true;sourceLocked:false;payrollIntegrated:false};
export function parseFinalReleaseBasis(raw:unknown):FinalReleaseBasis{
  const r=obj(raw);
  if(Object.keys(r).sort().join(',')!=='entries,periodId,revision,schemaVersion'||r.schemaVersion!==1||!id(r.periodId)||!positive(r.revision)||!Array.isArray(r.entries)||r.entries.length<1||r.entries.length>100)throw Error('فهرست نسخه نهایی نامعتبر است.');
  const entries=r.entries.map(v=>{const e=obj(v);if(Object.keys(e).sort().join(',')!=='employeeUserId,evidenceKey,snapshotId'||!id(e.employeeUserId)||!id(e.snapshotId)||!key(e.evidenceKey))throw Error('شناسه نسخه بازبینی نامعتبر است.');return {employeeUserId:e.employeeUserId,snapshotId:e.snapshotId,evidenceKey:e.evidenceKey};});
  if(new Set(entries.map(e=>e.employeeUserId)).size!==entries.length||new Set(entries.map(e=>e.snapshotId)).size!==entries.length||entries.some((e,i)=>i>0&&entries[i-1].employeeUserId>=e.employeeUserId))throw Error('فهرست نسخه‌های بازبینی تکراری یا نامرتب است.');
  return {schemaVersion:1,periodId:r.periodId,revision:r.revision,entries};
}
export function parseFinalReleaseInput(raw:unknown):FinalReleaseInput{
  const r=obj(raw);
  if(Object.keys(r).sort().join(',')!=='evidenceKey,periodId,previousReleaseId,revision'||!id(r.periodId)||!positive(r.revision)||!key(r.evidenceKey)||!(r.previousReleaseId===null||id(r.previousReleaseId)))throw Error('درخواست ثبت نهایی نامعتبر است.');
  return {periodId:r.periodId,revision:r.revision,evidenceKey:r.evidenceKey,previousReleaseId:r.previousReleaseId};
}
export function parseFinalReleaseReceipt(raw:unknown,periodId:string,revision?:number):FinalReleaseReceipt{
  const r=obj(raw);
  if(r.periodId!==periodId||!id(r.releaseId)||!positive(r.revision)||(revision!==undefined&&r.revision!==revision)||!key(r.evidenceKey)||!positive(r.sequence)||!positive(r.count)||r.count>100||typeof r.releasedAt!=='string'||!Number.isFinite(Date.parse(r.releasedAt))||r.worktimeFinalized!==true||r.sourceLocked!==false||r.payrollIntegrated!==false)throw Error('رسید ثبت نهایی نامعتبر است.');
  return r as unknown as FinalReleaseReceipt;
}
export type FinalReleaseStatus={periodId:string;revision:number;state:'READY'|'CURRENT'|'BLOCKED'|'STALE';count:number;input:FinalReleaseInput|null;receipt:FinalReleaseReceipt|null;message:string|null;sourceLocked:false;payrollIntegrated:false};
export function parseFinalReleaseStatus(raw:unknown,periodId:string,revision:number):FinalReleaseStatus{
  const r=obj(raw);
  if(r.periodId!==periodId||r.revision!==revision||!['READY','CURRENT','BLOCKED','STALE'].includes(String(r.state))||typeof r.count!=='number'||!Number.isSafeInteger(r.count)||r.count<0||r.count>100||r.sourceLocked!==false||r.payrollIntegrated!==false||!(r.message===null||typeof r.message==='string'))throw Error('وضعیت نسخه نهایی نامعتبر است.');
  const receipt=r.receipt===null?null:parseFinalReleaseReceipt(r.receipt,periodId);
  const input=r.input===null?null:parseFinalReleaseInput(r.input);
  if(input&&(input.periodId!==periodId||input.revision!==revision||input.previousReleaseId!==(receipt?.releaseId??null)))throw Error('شناسه نسخه تغییر کرده است.');
  if((r.state==='READY'&&!input)||(r.state!=='READY'&&input)||(r.state==='CURRENT'&&(!receipt||receipt.revision!==revision||receipt.count!==r.count))||(r.state==='STALE'&&!receipt)||(r.state==='BLOCKED'&&receipt))throw Error('وضعیت نسخه نهایی ناسازگار است.');
  return {...r,input,receipt} as FinalReleaseStatus;
}
