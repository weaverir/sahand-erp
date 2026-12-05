import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { COMPANY_PROFILE_ID,COMPANY_PROFILE_VIEW,COMPANY_PROFILE_UPDATE,CompanyProfileError,parseCompanyProfile,companyFields } from "./company-profile-policy";
async function allowed(tx:Prisma.TransactionClient,actor:string,permission:string){const g=await checkPermission({userId:actor,permission},tx);return g.allowed&&g.scopes.includes("ALL")&&!g.isSystemAdmin;}
async function requireRead(tx:Prisma.TransactionClient,actor:string){if(!await allowed(tx,actor,COMPANY_PROFILE_VIEW))throw new CompanyProfileError("مجوز مستقل مشاهده مشخصات شرکت لازم است.",403);}
const select={nationalId:true,economicCode:true,registrationNumber:true,phone:true,address:true,postalCode:true,version:true} satisfies Prisma.AccountingCompanyProfileSelect;
export async function readCompanyProfile(actor:string){return prisma.$transaction(async tx=>{await requireRead(tx,actor);const canEdit=await allowed(tx,actor,COMPANY_PROFILE_UPDATE);const profile=await tx.accountingCompanyProfile.findUnique({where:{id:COMPANY_PROFILE_ID},select});return {profile,canEdit};},{isolationLevel:"RepeatableRead",timeout:15000});}
export async function saveCompanyProfile(actor:string,raw:unknown){
 const input=parseCompanyProfile(raw);
 try{return await prisma.$transaction(async tx=>{
   await requireRead(tx,actor);if(!await allowed(tx,actor,COMPANY_PROFILE_UPDATE))throw new CompanyProfileError("مجوز مستقل ویرایش مشخصات شرکت لازم است.",403);
   const current=await tx.accountingCompanyProfile.findUnique({where:{id:COMPANY_PROFILE_ID},select});
   if((current?.version??0)!==input.version)throw new CompanyProfileError("نسخه اطلاعات تغییر کرده؛ صفحه را تازه کنید.",409);
   const fields=companyFields.filter(key=>!current||current[key]!==input.fields[key]);
   if(!fields.length)return {version:input.version};
   if(!current){await tx.accountingCompanyProfile.create({data:{id:COMPANY_PROFILE_ID,...input.fields}});}else{
     const changed=await tx.accountingCompanyProfile.updateMany({where:{id:COMPANY_PROFILE_ID,version:input.version},data:{...input.fields,version:{increment:1}}});if(changed.count!==1)throw new CompanyProfileError("نسخه اطلاعات تغییر کرده است.",409);
   }
   await tx.auditLog.create({data:{actorUserId:actor,action:"ACCOUNTING_COMPANY_PROFILE_SAVE",entityType:"AccountingCompanyProfile",entityId:COMPANY_PROFILE_ID,details:{fields,previousVersion:input.version,nextVersion:input.version+1}}});
   return {version:input.version+1};
 },{isolationLevel:"Serializable",timeout:15000});}catch(error){if(error&&typeof error==="object"&&"code" in error&&["P2002","P2034"].includes(String(error.code)))throw new CompanyProfileError("تعارض هم‌زمانی؛ صفحه را تازه کنید.",409);throw error;}
}
