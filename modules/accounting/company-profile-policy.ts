export const COMPANY_PROFILE_VIEW="accounting.company_profile.view";
export const COMPANY_PROFILE_UPDATE="accounting.company_profile.update";
export const COMPANY_PROFILE_ID="PRIMARY";
export const companyFields=["nationalId","economicCode","registrationNumber","phone","address","postalCode"] as const;
export class CompanyProfileError extends Error{constructor(message:string,public readonly statusCode=400){super(message);this.name="CompanyProfileError";}}
export function parseCompanyProfile(raw:unknown){
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new CompanyProfileError("فرم شرکت نامعتبر است.");
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).some(k=>k!=="version"&&!companyFields.some(f=>f===k)))throw new CompanyProfileError("فیلد اضافی مجاز نیست.");
  const text=(key:string,max:number)=>{const v=r[key];if(typeof v!=="string"||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw new CompanyProfileError("مقدار فرم نامعتبر است.");return v.trim();};
  const digits=(key:string,max:number)=>text(key,max).replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)-(d>="۰"?1776:1632)));
  const nationalId=digits("nationalId",40),economicCode=digits("economicCode",40),registrationNumber=digits("registrationNumber",40);
  if(!/^\d{11}$/.test(nationalId)||!/^\d{1,40}$/.test(economicCode)||!/^\d{1,40}$/.test(registrationNumber))throw new CompanyProfileError("شناسه ملی ۱۱ رقمی، شماره اقتصادی و شماره ثبت عددی لازم است.");
  const version=text("version",10);if(!/^(0|[1-9]\d{0,8})$/.test(version))throw new CompanyProfileError("نسخه فرم نامعتبر است.");
  return {version:Number(version),fields:{nationalId,economicCode,registrationNumber,phone:text("phone",60)||null,address:text("address",1000)||null,postalCode:digits("postalCode",40)||null}};
}
