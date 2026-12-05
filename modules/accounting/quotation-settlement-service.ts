import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { quotationDocumentSelect, verifyQuotationDocumentRow } from "@/modules/sales/quotation-document-service";
import { SETTLEMENT_VIEW, SETTLEMENT_CREATE, PAYMENT_LIMIT, SettlementError, settlementId, parsePayment, summarizeSettlement, tehranToday, SETTLEMENT_UPDATE, SETTLEMENT_APPROVE, VERSION_LIMIT, parseSettlementDecision, nextPaymentStatus, SETTLEMENT_FILTERS, type SettlementFilter, CHEQUE_VIEW, CHEQUE_TRANSFER, CHEQUE_EVIDENCE, CHEQUE_IMAGE_VIEW, parseChequeEvidence, validateChequeImage } from "./quotation-settlement-policy";

const fail=(message:string,status=409):never=>{throw new SettlementError(message,status);};
async function allowed(tx:Prisma.TransactionClient,actor:string,key:string) {
  const grant=await checkPermission({userId:actor,permission:key},tx);
  return grant.allowed&&grant.scopes.includes("ALL")&&!grant.isSystemAdmin;
}
async function requireRead(tx:Prisma.TransactionClient,actor:string) {
  if(!await allowed(tx,actor,SETTLEMENT_VIEW))fail("مجوز سراسری پرونده مالی لازم است.",403);
}
async function document(tx:Prisma.TransactionClient,id:string,allowConverted=false) {
  const row=await tx.quotation.findUnique({where:{id},select:quotationDocumentSelect});
  if(!row)return fail("پیش‌فاکتور یافت نشد.",404);
  if(!(row.status==="SENT"&&!row.salesOrder)&&!(allowConverted&&row.status==="CONVERTED"&&row.salesOrder))return fail("فقط پیش‌فاکتور صادرشده و تبدیل‌نشده قابل بررسی است.");
  let doc:ReturnType<typeof verifyQuotationDocumentRow>;
  try{doc=verifyQuotationDocumentRow(row);}catch{return fail("نسخه صادرشده قابل اعتبارسنجی نیست.");}
  if(!doc.issuedAt||doc.pricing.total==="0")return fail("سند معتبر و دارای مبلغ مثبت لازم است.");
  const digest=createHash("sha256").update(JSON.stringify({id,number:row.quoteNumber,customerId:row.customerId,doc})).digest("hex");
  return {row,doc,digest};
}
const caseSelect={quotationId:true,quotationRevision:true,documentDigest:true,totalAmount:true,version:true,decisionCount:true,approvedAt:true,approvedById:true,approvalNote:true,payments:{take:PAYMENT_LIMIT+1,orderBy:[{createdAt:"asc"},{id:"asc"}],select:{id:true,method:true,status:true,amount:true,bank:true,reference:true,branch:true,receivedDate:true,dueDate:true,note:true,createdById:true,createdAt:true,sayadId:true,issuerName:true,transferredTo:true,transferredAt:true,chequeImages:{select:{side:true}}}}} satisfies Prisma.QuotationFinancialCaseSelect;
async function context(tx:Prisma.TransactionClient,id:string,allowConverted=false) {
  const {row,doc,digest}=await document(tx,id,allowConverted);
  const financial=await tx.quotationFinancialCase.findUnique({where:{quotationId:id},select:caseSelect});
  if(financial&&(financial.quotationRevision.getTime()!==row.updatedAt.getTime()||financial.documentDigest!==digest||financial.totalAmount.toString()!==doc.pricing.total||financial.version!==financial.payments.length+financial.decisionCount||financial.version<1||financial.version>VERSION_LIMIT||!Number.isInteger(financial.decisionCount)||financial.decisionCount<0))return fail("پرونده مالی با نسخه سند سازگار نیست؛ نیازمند بررسی.");
  const payments=(financial?.payments??[]).map(p=>({...p,amount:p.amount.toString(),receivedDate:p.receivedDate.toISOString().slice(0,10),dueDate:p.dueDate?.toISOString().slice(0,10)??null,createdAt:p.createdAt.toISOString(),transferredAt:p.transferredAt?.toISOString()??null}));
  if(payments.some(p=>((p.status==="TRANSFERRED"||p.status==="TRANSFERRED_CLEARED")&&(p.method!=="CHEQUE"||!p.transferredTo?.trim()||!p.transferredAt))||(Boolean(p.transferredTo)!==Boolean(p.transferredAt))||(p.transferredTo&&!["TRANSFERRED","TRANSFERRED_CLEARED","BOUNCED"].includes(p.status))))return fail("شواهد واگذاری چک ناسازگار است.");
  let totals:ReturnType<typeof summarizeSettlement>;
  try{totals=summarizeSettlement(doc.pricing.total,payments);}catch{return fail("مبالغ ثبت‌شده پرونده معتبر نیستند.");}
  if(financial&&((Boolean(financial.approvedAt)!==Boolean(financial.approvedById))||(Boolean(financial.approvedAt)!==Boolean(financial.approvalNote))||(financial.approvedAt&&(!totals.eligible||financial.approvedAt.getTime()<row.issueDate.getTime()||financial.approvedAt.getTime()>Date.now()||!Number.isFinite(financial.approvedAt.getTime())))))return fail("شواهد تأیید مالی ناسازگار است.");
  return {row,doc,digest,financial,payments,totals};
}
// Follow-up after commercial conversion is allowed only for a proven, immutable invoice.
async function followUpContext(tx:Prisma.TransactionClient,id:string) {
  const c=await context(tx,id,true);
  if(c.row.status!=="CONVERTED")return c;
  const invoice=await tx.salesFinalInvoice.findUnique({where:{quotationId:id},select:{quotationId:true,invoiceNumber:true,quotationRevision:true,documentDigest:true,snapshotJson:true,totalAmount:true,settlementVersion:true,financialApprovedAt:true,issuedAt:true}});
  if(!c.financial||!invoice||invoice.quotationId!==id||invoice.invoiceNumber!==`INV-${id.toUpperCase()}`||invoice.quotationRevision.getTime()!==c.row.updatedAt.getTime()||invoice.documentDigest!==c.digest||invoice.snapshotJson!==JSON.stringify(c.doc)||invoice.totalAmount.toString()!==c.totals.total||!Number.isInteger(invoice.settlementVersion)||invoice.settlementVersion<1||invoice.settlementVersion>c.financial.version||!Number.isFinite(invoice.issuedAt.getTime())||!Number.isFinite(invoice.financialApprovedAt.getTime())||invoice.financialApprovedAt<c.row.issueDate||invoice.financialApprovedAt>invoice.issuedAt||invoice.issuedAt>new Date())return fail("پرونده سفارش ارسال‌شده فاقد شواهد معتبر فاکتور است.");
  return c;
}
export async function listSettlementQuotes(actor:string,page:number,filter:SettlementFilter="ALL") {
  if(!SETTLEMENT_FILTERS.includes(filter))return fail("وضعیت کارتابل نامعتبر است.",400);
  if(!Number.isInteger(page)||page<1||page>9999)return fail("صفحه نامعتبر است.",400);
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    const base:Prisma.QuotationWhereInput={vatRatePercent:{not:null},OR:[{status:"SENT",salesOrder:{is:null}},{status:"CONVERTED",salesOrder:{isNot:null},financialCase:{isNot:null},finalInvoice:{isNot:null}}]};
    const filters:Record<Exclude<SettlementFilter,"ALL">,Prisma.QuotationWhereInput>={
      UNREVIEWED:{status:"SENT",financialCase:{is:null}},
      PENDING:{status:"SENT",financialCase:{is:{approvedAt:null}}},
      APPROVED:{status:"SENT",financialCase:{is:{approvedAt:{not:null}}}},
      CONVERTED:{status:"CONVERTED"},
    };
    const where:Prisma.QuotationWhereInput=filter==="ALL"?base:{AND:[base,filters[filter]]};
    const count=await tx.quotation.count({where}),pages=Math.max(1,Math.ceil(count/25)),current=Math.min(page,pages);
    const rows=await tx.quotation.findMany({where,select:{...quotationDocumentSelect,financialCase:{select:{version:true,approvedAt:true}}},orderBy:[{issueDate:"desc"},{id:"desc"}],skip:(current-1)*25,take:25});
    return {rows:rows.map(row=>{
      // Do not leak raw snapshots or claim amounts are valid when a document is corrupt.
      let summary:{customerName:string;customerCode:string;total:string}|null=null;
      try{const doc=verifyQuotationDocumentRow(row);summary={customerName:doc.customerName,customerCode:doc.cmd.customerCode,total:doc.pricing.total};}catch{/* details remain guarded */}
      return {id:row.id,quoteNumber:row.quoteNumber,issueDate:row.issueDate,status:row.status,financialCase:row.financialCase,summary};
    }),count,pages,page:current};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}
export async function readSettlement(actor:string,rawId:unknown) {
  const id=settlementId(rawId);
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    const c=await followUpContext(tx,id);
    const canCreate=await allowed(tx,actor,SETTLEMENT_CREATE);
    const canUpdate=await allowed(tx,actor,SETTLEMENT_UPDATE),canApprove=await allowed(tx,actor,SETTLEMENT_APPROVE);
    const canTransfer=canUpdate&&await allowed(tx,actor,CHEQUE_TRANSFER),canEvidence=await allowed(tx,actor,CHEQUE_EVIDENCE),canImage=await allowed(tx,actor,CHEQUE_IMAGE_VIEW);
    // Display only allowlisted cheque actions, not raw audit JSON or private image data.
    const chequeIds=new Set(c.payments.filter(p=>p.method==="CHEQUE").map(p=>p.id));
    const historyRows=chequeIds.size?await tx.auditLog.findMany({where:{entityType:"QuotationFinancialCase",entityId:id,action:{in:["QUOTATION_PAYMENT_REGISTER","QUOTATION_SETTLEMENT_CLEAR","QUOTATION_SETTLEMENT_BOUNCE","QUOTATION_SETTLEMENT_VOID","QUOTATION_SETTLEMENT_TRANSFER","QUOTATION_SETTLEMENT_TRANSFER_CLEAR","QUOTATION_SETTLEMENT_TRANSFER_BOUNCE","QUOTATION_CHEQUE_EVIDENCE"]}},select:{id:true,action:true,details:true,createdAt:true,actor:{select:{fullName:true}}},orderBy:[{createdAt:"desc"},{id:"desc"}],take:101}):[];
    const history=historyRows.slice(0,100).flatMap(h=>{
      const details=h.details;
      if(!details||typeof details!=="object"||Array.isArray(details)||typeof details.paymentId!=="string"||!chequeIds.has(details.paymentId))return [];
      return [{id:h.id,paymentId:details.paymentId,action:h.action,at:h.createdAt.toISOString(),actor:h.actor?.fullName??null,reason:typeof details.reason==="string"?details.reason.slice(0,500):null}];
    });
    return {history,historyLimited:historyRows.length>100,canTransfer,canEvidence,canImage,converted:c.row.status==="CONVERTED",approvedAt:c.financial?.approvedAt?.toISOString()??null,approvalNote:c.financial?.approvalNote??null,canUpdate,canApprove,id,quoteNumber:c.row.quoteNumber,customerName:c.doc.customerName,customerCode:c.doc.cmd.customerCode,issuedAt:c.doc.issuedAt,revision:c.row.updatedAt.toISOString(),version:c.financial?.version??0,payments:c.payments.map(({createdById,chequeImages,...p})=>({...p,imageSides:canImage||canEvidence?(chequeImages??[]).map(x=>x.side):[],registeredByCurrentUser:createdById===actor})),totals:c.totals,canCreate:canCreate&&!c.financial?.approvedAt&&c.payments.length<PAYMENT_LIMIT&&c.totals.remaining!=="0"};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}
export async function registerPayment(actor:string,raw:unknown) {
  const input=parsePayment(raw);
  try{return await prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    if(!await allowed(tx,actor,SETTLEMENT_CREATE))return fail("مجوز مستقل ثبت پرداخت لازم است.",403);
    const c=await followUpContext(tx,input.quotationId);
    const existing=await tx.quotationPaymentEntry.findUnique({where:{id:input.id}});
    if(existing){
      if(existing.quotationId!==input.quotationId||existing.createdById!==actor||c.row.updatedAt.toISOString()!==input.revision||existing.method!==input.method||existing.amount.toString()!==input.amount||existing.bank!==input.bank||existing.reference!==input.reference||existing.branch!==input.branch||existing.receivedDate.toISOString().slice(0,10)!==input.receivedDate||(existing.dueDate?.toISOString().slice(0,10)??null)!==input.dueDate||existing.note!==input.note)return fail("شناسه ثبت تکراری یا نامعتبر است.");
      return {id:input.quotationId};
    }
    if(c.row.updatedAt.toISOString()!==input.revision||(c.financial?.version??0)!==input.version)return fail("نسخه پرونده تغییر کرده است؛ صفحه را تازه کنید.");
    if(c.financial?.approvedAt||input.version>=VERSION_LIMIT)return fail("پرونده تأییدشده یا غیرقابل تغییر است.");
    if(input.receivedDate>tehranToday())return fail("تاریخ دریافت نمی‌تواند در آینده باشد.",400);
    if(c.payments.length>=PAYMENT_LIMIT||BigInt(input.amount)>BigInt(c.totals.remaining))return fail("مبلغ یا تعداد ثبت‌ها بیش از مانده مجاز پرونده است.");
    if(c.financial){
      const changed=await tx.quotationFinancialCase.updateMany({where:{quotationId:input.quotationId,version:input.version,documentDigest:c.digest},data:{version:{increment:1}}});
      if(changed.count!==1)return fail("نسخه پرونده تغییر کرده است.");
    }else{
      await tx.quotationFinancialCase.create({data:{quotationId:input.quotationId,quotationRevision:c.row.updatedAt,documentDigest:c.digest,totalAmount:c.totals.total,createdById:actor}});
    }
    await tx.quotationPaymentEntry.create({data:{id:input.id,quotationId:input.quotationId,method:input.method,amount:input.amount,bank:input.bank,reference:input.reference,branch:input.branch,receivedDate:new Date(input.receivedDate+"T00:00:00Z"),dueDate:input.dueDate?new Date(input.dueDate+"T00:00:00Z"):null,note:input.note,createdById:actor}});
    await tx.auditLog.create({data:{actorUserId:actor,action:"QUOTATION_PAYMENT_REGISTER",entityType:"QuotationFinancialCase",entityId:input.quotationId,details:{converted:c.row.status==="CONVERTED",paymentId:input.id,method:input.method,amount:input.amount,documentDigest:c.digest,previousVersion:input.version,nextVersion:input.version+1}}});
    return {id:input.quotationId};
  },{isolationLevel:"Serializable",timeout:30000});}catch(error){
    if(typeof error==="object"&&error!==null&&"code" in error&&["P2002","P2003","P2034"].includes(String(error.code)))return fail("ثبت تکراری یا تعارض هم‌زمانی؛ صفحه را تازه کنید.");
    throw error;
  }
}

export async function decideSettlement(actor:string,raw:unknown){
  const input=parseSettlementDecision(raw);
  try{return await prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    const isCaseDecision=input.action==="APPROVE"||input.action==="REOPEN";
    if(!await allowed(tx,actor,isCaseDecision?SETTLEMENT_APPROVE:SETTLEMENT_UPDATE))return fail("مجوز مستقل تصمیم لازم است.",403);
    if(["TRANSFER","TRANSFER_CLEAR","TRANSFER_BOUNCE"].includes(input.action)&&!await allowed(tx,actor,CHEQUE_TRANSFER))return fail("مجوز مستقل واگذاری چک لازم است.",403);
    const c=await followUpContext(tx,input.quotationId), f=c.financial;
    if(!f||f.version!==input.version||c.row.updatedAt.toISOString()!==input.revision)return fail("نسخه پرونده تغییر کرده است.");
    const approved=Boolean(f.approvedAt);
    const payment=c.payments.find(p=>p.id===input.paymentId);
    let nextStatus:ReturnType<typeof nextPaymentStatus>|null=null;
    if(input.action==="APPROVE"){
      if(approved||!c.totals.eligible)return fail("پوشش کامل مبلغ با واریزهای تأییدشده و چک‌های معتبر لازم است.");
    }else if(input.action==="REOPEN"){
      if(!approved)return fail("پرونده تأیید نشده است.");
    }else{
      if(!payment)return fail("پرداخت متعلق به پرونده نیست.",404);
      nextStatus=nextPaymentStatus(payment.method,payment.status,input.action,approved);
    }
    const revoke=input.action==="REOPEN"||(approved&&nextStatus==="BOUNCED");
    const decision=input.action==="APPROVE"?{approvedAt:new Date(),approvedById:actor,approvalNote:input.reason}:revoke?{approvedAt:null,approvedById:null,approvalNote:null}:{};
    const cas=await tx.quotationFinancialCase.updateMany({where:{quotationId:input.quotationId,version:input.version,documentDigest:c.digest},data:{version:{increment:1},decisionCount:{increment:1},...decision}});
    if(cas.count!==1)return fail("نسخه پرونده تغییر کرده است.");
    if(payment&&nextStatus){
      const changed=await tx.quotationPaymentEntry.updateMany({where:{id:payment.id,quotationId:input.quotationId,status:payment.status},data:{status:nextStatus,...(input.action==="TRANSFER"?{transferredTo:input.recipient,transferredAt:new Date()}: {})}});
      if(changed.count!==1)return fail("وضعیت پرداخت تغییر کرده است.");
    }
    await tx.auditLog.create({data:{actorUserId:actor,action:"QUOTATION_SETTLEMENT_"+input.action,entityType:"QuotationFinancialCase",entityId:input.quotationId,details:{converted:c.row.status==="CONVERTED",paymentId:input.paymentId,previousStatus:payment?.status??null,nextStatus,reason:input.reason,...(input.action==="TRANSFER"?{recipient:input.recipient}:{}),approvalRevoked:revoke,documentDigest:c.digest,previousVersion:input.version,nextVersion:input.version+1}}});
    return {id:input.quotationId};
  },{isolationLevel:"Serializable",timeout:30000});}catch(error){
    if(typeof error==="object"&&error!==null&&"code" in error&&["P2002","P2003","P2034"].includes(String(error.code)))return fail("تعارض هم‌زمانی؛ صفحه را تازه کنید.");
    throw error;
  }
}

// Sales receives only the decision, never bank references, cheque details or accounting notes.
export async function readSalesSettlementStatus(actor:string,rawId:unknown){
  const id=settlementId(rawId);
  return prisma.$transaction(async tx=>{
    for(const key of ["sales.quotation.view","sales.customer.view","items.items.view"]){
      const grant=await checkPermission({userId:actor,permission:key},tx);
      if(!grant.allowed||!grant.scopes.includes("ALL"))return fail("مجوز مشاهده سند لازم است.",403);
    }
    const c=await followUpContext(tx,id);
    return {approvedAt:c.financial?.approvedAt?.toISOString()??null,status:c.financial?.approvedAt?"APPROVED":c.financial?"PENDING":"NOT_STARTED"};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}

// Internal transaction-bound reader; caller must enforce its own business permission.
export { context as readInvoiceSettlementContext };

// Evidence is append-only; each side and identity field is recorded once. No monetary mutation.
export async function saveChequeEvidence(actor:string,raw:unknown,rawImages:readonly {side:string;mime:string;content:Uint8Array}[]){
  const input=parseChequeEvidence(raw);
  if(rawImages.length>2)return fail("حداکثر دو تصویر مجاز است.",400);
  const images=rawImages.map(x=>validateChequeImage(x.side,x.mime,x.content));
  if(new Set(images.map(x=>x.side)).size!==images.length)return fail("تصویر تکراری است.",400);
  if(!input.sayadId&&!input.issuerName&&!images.length)return fail("اطلاعاتی برای ثبت وارد نشده است.",400);
  try{return await prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    if(!await allowed(tx,actor,CHEQUE_EVIDENCE))return fail("مجوز ثبت مستندات چک لازم است.",403);
    const c=await followUpContext(tx,input.quotationId),f=c.financial;
    if(!f||f.version!==input.version||c.row.updatedAt.toISOString()!==input.revision)return fail("نسخه پرونده تغییر کرده است.");
    const payment=c.payments.find(x=>x.id===input.paymentId);
    if(!payment||payment.method!=="CHEQUE"||payment.status==="VOIDED")return fail("چک معتبر یافت نشد.",404);
    if((payment.sayadId&&input.sayadId)||(payment.issuerName&&input.issuerName))return fail("مشخصات ثبت‌شده قابل بازنویسی نیست.");
    if(images.some(image=>payment.chequeImages?.some(existing=>existing.side===image.side)))return fail("تصویر این سمت قبلاً ثبت شده است.");
    const cas=await tx.quotationFinancialCase.updateMany({where:{quotationId:input.quotationId,version:input.version,documentDigest:c.digest},data:{version:{increment:1},decisionCount:{increment:1}}});
    if(cas.count!==1)return fail("نسخه پرونده تغییر کرده است.");
    if(input.sayadId||input.issuerName){
      const updated=await tx.quotationPaymentEntry.updateMany({where:{id:payment.id,quotationId:input.quotationId,method:"CHEQUE",...(input.sayadId?{sayadId:null}:{}),...(input.issuerName?{issuerName:null}:{})},data:{...(input.sayadId?{sayadId:input.sayadId}:{}),...(input.issuerName?{issuerName:input.issuerName}:{})}});
      if(updated.count!==1)return fail("مشخصات چک تغییر کرده است.");
    }
    for(const image of images)await tx.quotationChequeImage.create({data:{paymentId:payment.id,side:image.side,mime:image.mime,content:Buffer.from(image.content),digest:createHash("sha256").update(image.content).digest("hex"),createdById:actor}});
    await tx.auditLog.create({data:{actorUserId:actor,action:"QUOTATION_CHEQUE_EVIDENCE",entityType:"QuotationFinancialCase",entityId:input.quotationId,details:{paymentId:payment.id,identityAdded:Boolean(input.sayadId||input.issuerName),sides:images.map(x=>x.side),previousVersion:input.version,nextVersion:input.version+1}}});
    return {id:input.quotationId};
  },{isolationLevel:"Serializable",timeout:30000});}catch(error){
    if(typeof error==="object"&&error!==null&&"code" in error&&["P2002","P2003","P2034"].includes(String(error.code)))return fail("شناسه یا تصویر تکراری یا تعارض هم‌زمانی؛ صفحه را تازه کنید.");
    throw error;
  }
}
export async function readChequeImage(actor:string,quotationId:unknown,paymentId:unknown,side:unknown){
  const q=settlementId(quotationId),p=settlementId(paymentId);
  if(side!=="FRONT"&&side!=="BACK")return fail("تصویر یافت نشد.",404);
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    if(!await allowed(tx,actor,CHEQUE_IMAGE_VIEW))return fail("مجوز مشاهده تصویر چک لازم است.",403);
    const c=await followUpContext(tx,q);
    if(!c.payments.some(x=>x.id===p&&x.method==="CHEQUE"))return fail("چک یافت نشد.",404);
    const image=await tx.quotationChequeImage.findUnique({where:{paymentId_side:{paymentId:p,side}},select:{mime:true,content:true,digest:true}});
    if(!image)return fail("تصویر ثبت نشده است.",404);
    const valid=validateChequeImage(side,image.mime,image.content);
    if(createHash("sha256").update(valid.content).digest("hex")!==image.digest)return fail("تصویر قابل اعتبارسنجی نیست.");
    return valid;
  },{isolationLevel:"RepeatableRead",timeout:15000});
}
export async function listTreasuryCheques(actor:string,page:number,filter:string){
  if(!Number.isInteger(page)||page<1||page>9999||!["OPEN","TRANSFERRED","CLEARED","BOUNCED","ALL"].includes(filter))return fail("فیلتر نامعتبر است.",400);
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    if(!await allowed(tx,actor,CHEQUE_VIEW))return fail("مجوز خزانه چک لازم است.",403);
    const groups:Record<string,Prisma.QuotationPaymentEntryWhereInput>={OPEN:{status:{in:["REGISTERED","TRANSFERRED"]}},TRANSFERRED:{status:{in:["TRANSFERRED","TRANSFERRED_CLEARED"]}},CLEARED:{status:"CLEARED"},BOUNCED:{status:"BOUNCED"},ALL:{}};
    const base:Prisma.QuotationPaymentEntryWhereInput={method:"CHEQUE"};
    const where={...base,...groups[filter]};
    const count=await tx.quotationPaymentEntry.count({where}),pages=Math.max(1,Math.ceil(count/25)),current=Math.min(page,pages);
    const rows=await tx.quotationPaymentEntry.findMany({where,select:{id:true,quotationId:true,amount:true,bank:true,reference:true,dueDate:true,status:true,transferredTo:true,financialCase:{select:{quotation:{select:{quoteNumber:true,customer:{select:{name:true}}}}}}},orderBy:[{dueDate:"asc"},{id:"asc"}],skip:(current-1)*25,take:25});
    const stats=await tx.quotationPaymentEntry.groupBy({by:["status"],where:base,_count:{_all:true},_sum:{amount:true}});
    return {rows:rows.map(r=>({...r,amount:r.amount.toString(),dueDate:r.dueDate?.toISOString().slice(0,10)??null})),stats:stats.map(s=>({status:s.status,count:s._count._all,amount:s._sum.amount?.toString()??"0"})),count,pages,page:current};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}
