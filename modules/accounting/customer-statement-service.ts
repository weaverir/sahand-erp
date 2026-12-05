import "server-only";
import {prisma} from "@/libs/prisma";
import type {Prisma} from "@/generated/prisma/client";
import {checkPermission} from "@/modules/permissions/access-control";
import {readInvoiceSettlementContext} from "./quotation-settlement-service";
import {SETTLEMENT_VIEW,SettlementError} from "./quotation-settlement-policy";
import {STATEMENT_VIEW,STATEMENT_PRINT,STATEMENT_LIMIT,customerStatementId,parseCustomerDirectory,parseStatementRange,aggregateStatements} from "./customer-statement-policy";
const fail=(message:string,status=409):never=>{throw new SettlementError(message,status);};
async function allowed(tx:Prisma.TransactionClient,actor:string,permission:string){const g=await checkPermission({userId:actor,permission},tx);return g.allowed&&g.scopes.includes("ALL")&&!g.isSystemAdmin;}
async function requireRead(tx:Prisma.TransactionClient,actor:string){if(!await allowed(tx,actor,STATEMENT_VIEW)||!await allowed(tx,actor,SETTLEMENT_VIEW))fail("مجوز مستقل و سراسری مشاهده طرف حساب و پرونده مالی لازم است.",403);}
const customerSelect={id:true,code:true,name:true,nationalId:true,partyKind:true,economicCode:true,registrationNumber:true,phone:true,address:true,postalCode:true,isActive:true} satisfies Prisma.CustomerSelect;
export async function listStatementCustomers(actor:string,raw:Record<string,string|string[]|undefined>){
  const {q,page}=parseCustomerDirectory(raw);
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    const where:Prisma.CustomerWhereInput=q?{OR:[{name:{contains:q,mode:"insensitive"}},{code:{contains:q,mode:"insensitive"}},{nationalId:{contains:q}}]}:{};
    const count=await tx.customer.count({where}),pages=Math.max(1,Math.ceil(count/25)),current=Math.min(page,pages);
    const rows=await tx.customer.findMany({where,select:{id:true,code:true,name:true,nationalId:true,isActive:true},orderBy:[{name:"asc"},{id:"asc"}],skip:(current-1)*25,take:25});
    return {rows,count,pages,page:current,q};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}
const invoiceSelect={quotationId:true,invoiceNumber:true,quotationRevision:true,documentDigest:true,snapshotJson:true,totalAmount:true,settlementVersion:true,financialApprovedAt:true,issuedAt:true} satisfies Prisma.SalesFinalInvoiceSelect;
type Invoice=Prisma.SalesFinalInvoiceGetPayload<{select:typeof invoiceSelect}>;
type Context=Awaited<ReturnType<typeof readInvoiceSettlementContext>>;
function projectInvoice(invoice:Invoice,c:Context,customerId:string,now:Date){
  const f=c.financial,id=c.row.id;
  if(c.row.customerId!==customerId||!f||invoice.quotationId!==id||invoice.invoiceNumber!==`INV-${id.toUpperCase()}`||invoice.quotationRevision.getTime()!==c.row.updatedAt.getTime()||invoice.documentDigest!==c.digest||invoice.snapshotJson!==JSON.stringify(c.doc)||invoice.totalAmount.toString()!==c.totals.total||!Number.isInteger(invoice.settlementVersion)||invoice.settlementVersion<1||invoice.settlementVersion>f.version||!Number.isFinite(invoice.issuedAt.getTime())||!Number.isFinite(invoice.financialApprovedAt.getTime())||invoice.financialApprovedAt<c.row.issueDate||invoice.financialApprovedAt>invoice.issuedAt||invoice.issuedAt>now)return fail("شواهد فاکتور نهایی یا پرونده مالی ناسازگار است؛ گزارش ناقص صادر نمی‌شود.");
  return {id,number:invoice.invoiceNumber,quoteNumber:c.row.quoteNumber,issuedAt:invoice.issuedAt.toISOString(),customerName:c.doc.customerName,customerCode:c.doc.cmd.customerCode,legal:c.doc.legal??null,pricing:c.doc.pricing,lines:c.doc.lines.map((l,i)=>({sku:l.sku,name:l.name,quantity:l.quantity,unit:l.unit,unitPrice:l.unitPrice,gross:c.doc.pricing.lines[i].gross,discount:c.doc.pricing.lines[i].discount,net:c.doc.pricing.lines[i].net})),payments:c.payments.map(p=>({id:p.id,method:p.method,status:p.status,amount:p.amount,receivedDate:p.receivedDate,dueDate:p.dueDate,transferredTo:p.transferredTo??null})),totals:c.totals,approved:Boolean(f.approvedAt)};
}
export async function readCustomerStatement(actor:string,rawId:unknown,raw:Record<string,string|string[]|undefined>,forPrint=false){
  const id=customerStatementId(rawId),now=new Date(),range=parseStatementRange(raw,now);
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    const canPrint=await allowed(tx,actor,STATEMENT_PRINT);if(forPrint&&!canPrint)fail("مجوز مستقل چاپ صورتحساب لازم است.",403);
    const customer=await tx.customer.findUnique({where:{id},select:customerSelect});if(!customer)return fail("طرف حساب یافت نشد.",404);
    const where:Prisma.SalesFinalInvoiceWhereInput={quotation:{customerId:id},...(range.start&&range.end?{issuedAt:{gte:range.start,lt:range.end}}:{})};
    const invoices=await tx.salesFinalInvoice.findMany({where,select:invoiceSelect,orderBy:[{issuedAt:"asc"},{quotationId:"asc"}],take:STATEMENT_LIMIT+1});
    if(invoices.length>STATEMENT_LIMIT)return fail("بیش از ۲۵۰ فاکتور در گزارش وجود دارد؛ بازه را کوتاه‌تر کنید. گزارش ناقص صادر نمی‌شود.",422);
    const rows=[];
    for(const invoice of invoices){const c=await readInvoiceSettlementContext(tx,invoice.quotationId,true);rows.push(projectInvoice(invoice,c,id,now));}
    return {customer,range:{mode:range.mode,from:range.from,to:range.to},asOf:now.toISOString(),canPrint,rows,totals:aggregateStatements(rows)};
  },{isolationLevel:"RepeatableRead",timeout:60000});
}
export type CustomerStatement=Awaited<ReturnType<typeof readCustomerStatement>>;
