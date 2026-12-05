import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { QUOTE_CREATE, QUOTE_READ_GRANTS, QuotationError, parseQuotationDraft, calculateQuotation, validateQuoteUnit, validateReleaseQuoteLines, quoteSummary } from "./quotation-pricing-policy";
async function allowed(tx: Prisma.TransactionClient, actor: string, permission: string) {
  const grant = await checkPermission({userId:actor,permission},tx);
  return grant.allowed && grant.scopes.includes("ALL");
}
async function requireRead(tx: Prisma.TransactionClient, actor:string) {
  for(const key of QUOTE_READ_GRANTS) if(!await allowed(tx,actor,key)) throw new QuotationError("مجوز سراسری پیش‌فاکتور، مشتریان و کالاها لازم است.",403);
}
export async function createQuotationDraft(actor: string, raw: unknown) {
  const cmd=parseQuotationDraft(raw), pricing=calculateQuotation(cmd);
  const fingerprint=createHash("sha256").update(JSON.stringify(cmd)).digest("hex");
  try { return await prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    if(!await allowed(tx,actor,QUOTE_CREATE)) throw new QuotationError("مجوز مستقل ثبت پیش‌فاکتور لازم است.",403);
    const previous=await tx.quotation.findUnique({where:{id:cmd.id},select:{id:true,pricingSnapshot:true}});
    if(previous){
      const p=previous.pricingSnapshot;
      if(p&&typeof p==="object"&&!Array.isArray(p)&&p.version===1&&p.createdBy===actor&&p.fingerprint===fingerprint)return {id:previous.id};
      throw new QuotationError("شناسه ثبت قبلاً استفاده شده است.",409);
    }
    validateReleaseQuoteLines(cmd.lines);
    const customer=await tx.customer.findFirst({where:{code:cmd.customerCode,isActive:true},select:{id:true,code:true,name:true}});
    if(!customer)throw new QuotationError("مشتری فعال با این کد یافت نشد.",404);
    const skus=[...new Set(cmd.lines.map(l=>l.sku))];
    const items=await tx.item.findMany({where:{sku:{in:skus},isActive:true,itemType:"FINISHED_GOOD"},select:{id:true,sku:true,name:true,baseUnit:true},take:skus.length});
    const map=new Map(items.map(item=>[item.sku,item]));
    const resolved=cmd.lines.map(line=>{
      const item=map.get(line.sku);
      if(!item)throw new QuotationError(`کالای نهایی فعال پیدا نشد: ${line.sku}`,404);
      validateQuoteUnit(line.quantity,item.baseUnit);
      return {line,item};
    });
    const row=await tx.quotation.create({data:{id:cmd.id,quoteNumber:`PF-${cmd.id.toUpperCase()}`,customerId:customer.id,status:"DRAFT",currencyCode:"IRR",notes:cmd.notes||null,vatRatePercent:pricing.vatRate,pricingSnapshot:{version:1,createdBy:actor,fingerprint,customer:{code:customer.code,name:customer.name},lines:resolved.map(({line,item})=>({...line,itemId:item.id,name:item.name,unit:item.baseUnit})),pricing},lines:{create:resolved.map(({line,item},index)=>({lineNumber:index+1,itemId:item.id,quantity:line.quantity,unitPrice:line.unitPrice,discountPercent:line.discountMode==="PERCENT"?line.discountValue:"0",discountAmount:line.discountMode==="AMOUNT"?line.discountValue:null}))}},select:{id:true}});
    await tx.auditLog.create({data:{actorUserId:actor,action:"QUOTATION_DRAFT_CREATE",entityType:"Quotation",entityId:row.id,details:{fingerprint,customerId:customer.id,vatRate:pricing.vatRate,total:pricing.total,lineCount:cmd.lines.length}}});
    return row;
  },{isolationLevel:"Serializable",timeout:30000}); } catch(error) {
    if(typeof error==="object"&&error!==null&&"code" in error&&["P2002","P2003","P2034"].includes(String(error.code)))throw new QuotationError("تعارض ثبت؛ صفحه را تازه کنید یا همان درخواست را دوباره ارسال کنید.",409);
    throw error;
  }
}
export async function readQuotationDrafts(actor:string, requestedPage:number) {
  if(!Number.isInteger(requestedPage)||requestedPage<1||requestedPage>9999)throw new QuotationError("صفحه نامعتبر است.");
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    const writable=await allowed(tx,actor,QUOTE_CREATE);
    const where: Prisma.QuotationWhereInput={vatRatePercent:{not:null},status:"DRAFT"};
    const count=await tx.quotation.count({where});
    const pages=Math.max(1,Math.ceil(count/25)),page=Math.min(pages,requestedPage);
    const rows=await tx.quotation.findMany({where,orderBy:[{createdAt:"desc"},{id:"desc"}],skip:(page-1)*25,take:25,select:{id:true,quoteNumber:true,createdAt:true,vatRatePercent:true,pricingSnapshot:true,notes:true,customer:{select:{code:true,name:true}},lines:{orderBy:{lineNumber:"asc"},take:20,select:{id:true,lineNumber:true,quantity:true,unitPrice:true,discountPercent:true,discountAmount:true,item:{select:{sku:true,name:true,baseUnit:true}}}},_count:{select:{lines:true}}}});
    return {writable,count,pages,page,rows:rows.map(({pricingSnapshot,vatRatePercent,lines,...row})=>{const summary=quoteSummary(pricingSnapshot);return {...row,lines:lines.map(l=>({...l,quantity:l.quantity.toString(),unitPrice:l.unitPrice.toString(),discountPercent:l.discountPercent.toString(),discountAmount:l.discountAmount?.toString()??null})),summary:summary?.vatRate===vatRatePercent?summary:null};})};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}
