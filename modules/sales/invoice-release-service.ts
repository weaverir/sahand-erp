import "server-only";
import { prisma } from "@/libs/prisma";
import { checkPermission } from "@/modules/permissions/access-control";
import { readInvoiceSettlementContext } from "@/modules/accounting/quotation-settlement-service";
import { settlementId, VERSION_LIMIT, tehranToday } from "@/modules/accounting/quotation-settlement-policy";
import { QUOTE_READ_GRANTS, QuotationError } from "./quotation-pricing-policy";
import { validateQuantity } from "./order-policy";
const fail=(message:string,statusCode=409):never=>{throw new QuotationError(message,statusCode);};
export async function releaseInvoiceOrder(actor:string,raw:{id:unknown;revision:unknown;version:unknown;orderNumber:unknown;requestedDate:unknown;note:unknown}){
  const id=settlementId(raw.id),{revision,version,orderNumber,requestedDate,note}=raw;
  if(typeof revision!=="string"||revision.length!==24||typeof version!=="number"||!Number.isInteger(version)||version<1||version>VERSION_LIMIT)return fail("نسخه نامعتبر است.",400);
  const expected=new Date(revision);
  if(!Number.isFinite(expected.getTime())||expected.toISOString()!==revision)return fail("نسخه نامعتبر است.",400);
  if(typeof orderNumber!=="string"||(orderNumber!==""&&!/^CRM-[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(orderNumber)))return fail("شماره سفارش ورودی نامعتبر است.",400);
  if(typeof requestedDate!=="string"||!/^20\d\d-\d\d-\d\d$/.test(requestedDate))return fail("تاریخ درخواستی معتبر لازم است.",400);
  const requested=new Date(requestedDate+"T00:00:00.000Z");
  if(!Number.isFinite(requested.getTime())||requested.toISOString().slice(0,10)!==requestedDate||(!orderNumber&&requestedDate<tehranToday()))return fail("تاریخ درخواستی نامعتبر است.",400);
  if(typeof note!=="string"||note.trim().length<3||note.length>1000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(note))return fail("شرح تصمیم لازم است.",400);
  try{return await prisma.$transaction(async tx=>{
    for(const permission of [...QUOTE_READ_GRANTS,"sales.sales_order.view","sales.sales_order.approve",...(!orderNumber?["sales.sales_order.create"]:[])]){
      const grant=await checkPermission({userId:actor,permission},tx);
      if(!grant.allowed||!grant.scopes.includes("ALL")||(permission==="sales.sales_order.approve"&&grant.isSystemAdmin))return fail("مجوز مستقل و سراسری فروش لازم است.",403);
    }
    const c=await readInvoiceSettlementContext(tx,id),f=c.financial;
    if(!f?.approvedAt||!f.approvedById||!c.totals.eligible||f.version!==version||c.row.updatedAt.getTime()!==expected.getTime()||f.approvedById===actor||c.doc.createdBy===actor)return fail("تأیید مالی جاری و تصمیم مستقل فروش برای همین نسخه لازم است.");
    const invoice=await tx.salesFinalInvoice.findUnique({where:{quotationId:id}});
    if(!invoice||invoice.quotationId!==id||invoice.invoiceNumber!==`INV-${id.toUpperCase()}`||invoice.documentDigest!==c.digest||invoice.quotationRevision.getTime()!==expected.getTime()||invoice.snapshotJson!==JSON.stringify(c.doc)||invoice.totalAmount.toString()!==c.doc.pricing.total||invoice.settlementVersion<1||invoice.settlementVersion>version||invoice.financialApprovedAt>invoice.issuedAt||f.approvedAt<invoice.financialApprovedAt||invoice.issuedAt>new Date())return fail("فاکتور نهایی معتبر برای همین سند لازم است.");
    const doc=c.doc;
    if(doc.lines.length>10||new Set(doc.lines.map(l=>l.itemId)).size!==doc.lines.length)return fail("موتور فعلی تولید حداکثر ده محصول متمایز در یک سفارش می‌پذیرد.");
    const customer=await tx.customer.findUnique({where:{id:c.row.customerId},select:{isActive:true}});
    const items=await tx.item.findMany({where:{id:{in:doc.lines.map(l=>l.itemId)},isActive:true,itemType:"FINISHED_GOOD"},select:{id:true,baseUnit:true}});
    if(!customer?.isActive||doc.lines.some(l=>!items.some(i=>i.id===l.itemId&&i.baseUnit===l.unit)))return fail("مشتری، محصول یا واحد فعلی معتبر نیست.");
    const lines=doc.lines.map((l,i)=>({lineNumber:i+1,itemId:l.itemId,quantity:validateQuantity(l.quantity,l.unit),unitPrice:l.unitPrice,discountPercent:l.discountMode==="PERCENT"?l.discountValue:"0"}));
    const existing=orderNumber?await tx.salesOrder.findUnique({where:{orderNumber},select:{id:true,status:true,quotationId:true,customerId:true,currencyCode:true,requestedDeliveryDate:true,lines:{orderBy:{lineNumber:"asc"},select:{lineNumber:true,itemId:true,quantity:true,unitPrice:true}},productionReview:{select:{stage:true,revision:true,createdByUserId:true,salesActorId:true,release:{select:{salesOrderId:true}}}}}}):null;
    if(orderNumber&&(!existing||existing.status!=="DRAFT"||existing.quotationId||existing.customerId!==c.row.customerId||existing.currencyCode!=="IRR"||existing.requestedDeliveryDate?.toISOString().slice(0,10)!==requestedDate||existing.productionReview?.stage!=="SALES_PENDING"||existing.productionReview.revision!==1||existing.productionReview.createdByUserId===actor||existing.productionReview.salesActorId||existing.productionReview.release||existing.lines.length!==lines.length||existing.lines.some((l,i)=>l.lineNumber!==lines[i].lineNumber||l.itemId!==lines[i].itemId||l.quantity.toString()!==lines[i].quantity||l.unitPrice.toString()!==lines[i].unitPrice)))return fail("سفارش ورودی باید پیش‌نویس، مستقل و دقیقاً منطبق با مشتری، موعد، اقلام، مقدار و نرخ فاکتور باشد.");
    const locked=await tx.quotationFinancialCase.updateMany({where:{quotationId:id,version,documentDigest:c.digest,approvedAt:f.approvedAt,approvedById:f.approvedById},data:{version}});
    if(locked.count!==1)return fail("تأیید مالی هم‌زمان تغییر کرده است.");
    // Preserve the issued document revision: conversion changes workflow, not commercial terms.
    const converted=await tx.quotation.updateMany({where:{id,status:"SENT",updatedAt:expected,salesOrder:{is:null}},data:{status:"CONVERTED",updatedAt:expected}});
    if(converted.count!==1)return fail("پیش‌فاکتور قبلاً تبدیل شده یا تغییر کرده است.");
    const now=new Date();
    let orderId:string;
    if(existing){
      const updated=await tx.salesOrder.updateMany({where:{id:existing.id,status:"DRAFT",quotationId:null},data:{quotationId:id,status:"CONFIRMED"}});
      if(updated.count!==1)return fail("سفارش تغییر کرده است.");
      for(const l of lines){const r=await tx.salesOrderLine.updateMany({where:{salesOrderId:existing.id,lineNumber:l.lineNumber,itemId:l.itemId,quantity:l.quantity,unitPrice:l.unitPrice},data:{discountPercent:l.discountPercent}});if(r.count!==1)return fail("اقلام سفارش تغییر کرده‌اند.");}
      const reviewed=await tx.salesProductionReview.updateMany({where:{salesOrderId:existing.id,stage:"SALES_PENDING",revision:1,salesActorId:null},data:{stage:"PRODUCTION_PENDING",revision:2,salesActorId:actor,salesAt:now,salesNote:note.trim()}});
      if(reviewed.count!==1)return fail("نسخه بررسی سفارش تغییر کرده است.");
      orderId=existing.id;
    }else{
      const order=await tx.salesOrder.create({data:{orderNumber:`SO-${id.toUpperCase()}`,customerId:c.row.customerId,quotationId:id,status:"CONFIRMED",currencyCode:"IRR",requestedDeliveryDate:requested,notes:doc.cmd.notes||null,lines:{create:lines},productionReview:{create:{stage:"PRODUCTION_PENDING",revision:2,createdByUserId:doc.createdBy,salesActorId:actor,salesAt:now,salesNote:note.trim()}}},select:{id:true}});
      orderId=order.id;
    }
    await tx.auditLog.create({data:{actorUserId:actor,action:"SALES_INVOICE_RELEASE",entityType:"SalesOrder",entityId:orderId,details:{quotationId:id,invoiceNumber:invoice.invoiceNumber,documentDigest:c.digest,settlementVersion:version,financialApprovedAt:f.approvedAt.toISOString(),total:doc.pricing.total,requestedDate,note:note.trim(),source:existing?"EXISTING_INTAKE":"INVOICE"}}});
    return {id:orderId};
  },{isolationLevel:"Serializable",timeout:30000});}catch(error){if(typeof error==="object"&&error!==null&&"code" in error&&["P2002","P2003","P2034"].includes(String(error.code)))return fail("تعارض هم‌زمانی یا سفارش تکراری؛ صفحه را تازه کنید.");throw error;}
}
