import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { readInvoiceSettlementContext } from "@/modules/accounting/quotation-settlement-service";
import { settlementId, VERSION_LIMIT } from "@/modules/accounting/quotation-settlement-policy";
import { QUOTE_READ_GRANTS, QuotationError, validateReleaseQuoteLines, releaseQuoteLinesValid } from "./quotation-pricing-policy";
export const INVOICE_APPROVE = "sales.final_invoice.approve";
const fail=(message:string,status=409):never=>{throw new QuotationError(message,status);};
async function allowed(tx:Prisma.TransactionClient,actor:string,key:string,explicit=false){
  const grant=await checkPermission({userId:actor,permission:key},tx);
  return grant.allowed&&grant.scopes.includes("ALL")&&(!explicit||!grant.isSystemAdmin);
}
async function requireRead(tx:Prisma.TransactionClient,actor:string){
  for(const key of QUOTE_READ_GRANTS)if(!await allowed(tx,actor,key))fail("مجوز سراسری مشاهده سند لازم است.",403);
}
const select={quotationId:true,invoiceNumber:true,quotationRevision:true,documentDigest:true,snapshotJson:true,totalAmount:true,settlementVersion:true,financialApprovedAt:true,issuedAt:true} satisfies Prisma.SalesFinalInvoiceSelect;
type Context=Awaited<ReturnType<typeof readInvoiceSettlementContext>>;
function snapshot(c:Context){return JSON.stringify(c.doc);}
function eligible(c:Context,actor:string){return Boolean(c.financial?.approvedAt&&c.financial.approvedById&&c.financial.approvedById!==actor&&c.totals.eligible);}
export async function readFinalInvoice(actor:string,rawId:unknown,forPrint=false){
  const id=settlementId(rawId);
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    if(forPrint&&!await allowed(tx,actor,"sales.quotation.export"))return fail("مجوز چاپ لازم است.",403);
    const c=await readInvoiceSettlementContext(tx,id,true);
    const invoice=await tx.salesFinalInvoice.findUnique({where:{quotationId:id},select});
    if(invoice&&(invoice.quotationId!==id||invoice.invoiceNumber!==`INV-${id.toUpperCase()}`||invoice.quotationRevision.getTime()!==c.row.updatedAt.getTime()||invoice.documentDigest!==c.digest||invoice.snapshotJson!==snapshot(c)||invoice.totalAmount.toString()!==c.doc.pricing.total||invoice.financialApprovedAt>invoice.issuedAt||!c.financial||invoice.settlementVersion<1||invoice.settlementVersion>c.financial.version))return fail("شواهد فاکتور نهایی ناسازگار است.");
    if(c.row.status==="CONVERTED"&&!invoice)return fail("فاکتور تبدیل‌شده فاقد سند قطعی است.");
    if(forPrint&&!invoice)return fail("فاکتور نهایی هنوز صادر نشده است.");
    const releaseCompatible=releaseQuoteLinesValid(c.doc.cmd.lines);
    return {releaseCompatible,doc:c.doc,quoteNumber:c.row.quoteNumber,revision:c.row.updatedAt.toISOString(),version:c.financial?.version??0,financialApproved:Boolean(c.financial?.approvedAt),invoice:invoice?{number:invoice.invoiceNumber,issuedAt:invoice.issuedAt.toISOString(),financialApprovedAt:invoice.financialApprovedAt.toISOString()}:null,orderId:c.row.salesOrder&&await allowed(tx,actor,"sales.sales_order.view")?c.row.salesOrder.id:null,converted:c.row.status==="CONVERTED",canRelease:releaseCompatible&&Boolean(invoice)&&!c.row.salesOrder&&eligible(c,actor)&&c.doc.createdBy!==actor&&await allowed(tx,actor,"sales.sales_order.view")&&await allowed(tx,actor,"sales.sales_order.approve",true),canIssue:releaseCompatible&&!invoice&&eligible(c,actor)&&await allowed(tx,actor,INVOICE_APPROVE,true),canPrint:Boolean(invoice)&&(forPrint||await allowed(tx,actor,"sales.quotation.export"))};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}
export async function issueFinalInvoice(actor:string,rawId:unknown,revision:unknown,version:unknown){
  const id=settlementId(rawId);
  if(typeof revision!=="string"||revision.length!==24||typeof version!=="number"||!Number.isInteger(version)||version<1||version>VERSION_LIMIT)return fail("نسخه سند یا پرونده نامعتبر است.",400);
  const expected=new Date(revision);
  if(!Number.isFinite(expected.getTime())||expected.toISOString()!==revision)return fail("نسخه سند نامعتبر است.",400);
  try{return await prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    if(!await allowed(tx,actor,INVOICE_APPROVE,true))return fail("مجوز مستقل صدور فاکتور لازم است.",403);
    const c=await readInvoiceSettlementContext(tx,id),f=c.financial;
    if(!f||!f.approvedAt||!eligible(c,actor)||f.version!==version||c.row.updatedAt.getTime()!==expected.getTime())return fail("تأیید مالی مستقل و معتبر برای همین نسخه لازم است؛ صفحه را تازه کنید.");
    validateReleaseQuoteLines(c.doc.cmd.lines);
    if(await tx.salesFinalInvoice.findUnique({where:{quotationId:id},select:{quotationId:true}}))return fail("فاکتور این پیش‌فاکتور قبلاً صادر شده است.");
    // Acquire the same financial-case row used by approval/revocation, without changing the decision version.
    const locked=await tx.quotationFinancialCase.updateMany({where:{quotationId:id,version,documentDigest:c.digest,approvedAt:f.approvedAt,approvedById:f.approvedById},data:{version}});
    if(locked.count!==1)return fail("تأیید مالی تغییر کرده است.");
    const issuedAt=new Date(),invoiceNumber=`INV-${id.toUpperCase()}`;
    await tx.salesFinalInvoice.create({data:{quotationId:id,invoiceNumber,quotationRevision:expected,documentDigest:c.digest,snapshotJson:snapshot(c),totalAmount:c.doc.pricing.total,settlementVersion:version,financialApprovedAt:f.approvedAt,issuedAt,issuedById:actor}});
    await tx.auditLog.create({data:{actorUserId:actor,action:"SALES_FINAL_INVOICE_ISSUE",entityType:"SalesFinalInvoice",entityId:id,details:{invoiceNumber,documentDigest:c.digest,quotationRevision:revision,settlementVersion:version,financialApprovedAt:f.approvedAt.toISOString(),total:c.doc.pricing.total}}});
    return {id};
  },{isolationLevel:"Serializable",timeout:30000});}catch(error){if(typeof error==="object"&&error!==null&&"code" in error&&["P2002","P2003","P2034"].includes(String(error.code)))return fail("صدور تکراری یا تعارض هم‌زمانی؛ صفحه را تازه کنید.");throw error;}
}
