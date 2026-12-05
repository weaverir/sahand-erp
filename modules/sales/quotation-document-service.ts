import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { QUOTE_CREATE, QUOTE_READ_GRANTS, QuotationError, parseQuotationDraft, calculateQuotation, validateQuoteUnit, validateReleaseQuoteLines, releaseQuoteLinesValid, type QuotationDraft } from "./quotation-pricing-policy";

const UPDATE = "sales.quotation.update";
const APPROVE = "sales.quotation.approve";
const EXPORT = "sales.quotation.export";
const select = {
  id:true, quoteNumber:true, status:true, currencyCode:true, notes:true, issueDate:true, updatedAt:true,
  vatRatePercent:true, pricingSnapshot:true, customerId:true,
  salesOrder:{select:{id:true}},
  lines:{orderBy:{lineNumber:"asc"},take:21,select:{lineNumber:true,itemId:true,quantity:true,unitPrice:true,discountPercent:true,discountAmount:true}},
} satisfies Prisma.QuotationSelect;
type Row = Prisma.QuotationGetPayload<{select:typeof select}>;
const fail = (message:string,status=409):never=>{throw new QuotationError(message,status);};
function record(value:unknown):Record<string,unknown> {
  if(!value||typeof value!=="object"||Array.isArray(value))return fail("نسخه ذخیره‌شده سند نامعتبر است.");
  return value as Record<string,unknown>;
}
function identifier(id:unknown):string {
  if(typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))return fail("شناسه سند نامعتبر است.",400);
  return id;
}
function revision(raw:unknown):Date {
  if(typeof raw!=="string"||raw.length!==24)return fail("نسخه سند نامعتبر است.",400);
  const date=new Date(raw);
  if(!Number.isFinite(date.getTime())||date.toISOString()!==raw)return fail("نسخه سند نامعتبر است.",400);
  return date;
}
async function allowed(tx:Prisma.TransactionClient,actor:string,permission:string) {
  const grant=await checkPermission({userId:actor,permission},tx);
  return grant.allowed&&grant.scopes.includes("ALL");
}
async function requireRead(tx:Prisma.TransactionClient,actor:string) {
  for(const key of QUOTE_READ_GRANTS)if(!await allowed(tx,actor,key))fail("مجوز سراسری مشاهده پیش‌فاکتور، مشتری و کالا لازم است.",403);
}
async function requireWrite(tx:Prisma.TransactionClient,actor:string,key:string) {
  await requireRead(tx,actor);
  if(!await allowed(tx,actor,key))fail("مجوز مستقل این عملیات لازم است.",403);
}
function exactText(value:unknown,max:number):string {
  if(typeof value!=="string"||!value.trim()||value.length>max)return fail("مشخصات ذخیره‌شده سند نامعتبر است.");
  return value;
}
function nullableLegalText(value:unknown,max:number):string|null {
  if(value===null)return null;
  if(typeof value!=="string"||value.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))return fail("مشخصات حقوقی سند نامعتبر است.");
  return value;
}
function parseLegal(value:unknown){
  const raw=record(value),buyer=record(raw.buyer),seller=raw.seller===null?null:record(raw.seller);
  if(raw.version!==1||(buyer.partyKind!==null&&buyer.partyKind!=="COMPANY"&&buyer.partyKind!=="INDIVIDUAL"))return fail("نسخه مشخصات حقوقی نامعتبر است.");
  const party=(x:Record<string,unknown>)=>({nationalId:nullableLegalText(x.nationalId,40),economicCode:nullableLegalText(x.economicCode,40),registrationNumber:nullableLegalText(x.registrationNumber,40),phone:nullableLegalText(x.phone,60),address:nullableLegalText(x.address,1000),postalCode:nullableLegalText(x.postalCode,40)});
  return {version:1,buyer:{partyKind:buyer.partyKind as "COMPANY"|"INDIVIDUAL"|null,...party(buyer)},seller:seller?party(seller):null};
}
const buyerLegalSelect={nationalId:true,partyKind:true,economicCode:true,registrationNumber:true,phone:true,address:true,postalCode:true} as const;
async function captureLegal(tx:Prisma.TransactionClient,buyer:{nationalId:string|null;partyKind:"COMPANY"|"INDIVIDUAL"|null;economicCode:string|null;registrationNumber:string|null;phone:string|null;address:string|null;postalCode:string|null}){
  const seller=await tx.accountingCompanyProfile.findUnique({where:{id:"PRIMARY"},select:{nationalId:true,economicCode:true,registrationNumber:true,phone:true,address:true,postalCode:true}});
  // Reconstruct in stable order; existing historical documents have no legal property.
  return parseLegal({version:1,buyer,seller});
}
function verify(row:Row) {
  if(row.currencyCode!=="IRR"||(row.vatRatePercent!==0&&row.vatRatePercent!==10)||!["DRAFT","SENT","CONVERTED"].includes(row.status)||(row.status==="CONVERTED"&&!row.salesOrder))return fail("این سند در گردش جدید قابل استفاده نیست.");
  const snapshot=record(row.pricingSnapshot), customer=record(snapshot.customer);
  if(snapshot.version!==1||typeof snapshot.createdBy!=="string"||typeof snapshot.fingerprint!=="string"||!/^[0-9a-f]{64}$/.test(snapshot.fingerprint)||!Array.isArray(snapshot.lines)||snapshot.lines.length!==row.lines.length)return fail("نسخه محاسبات یا اقلام سند ناقص است.");
  const stored=snapshot.lines.map(value=>{const line=record(value);return {sku:line.sku,quantity:line.quantity,unitPrice:line.unitPrice,discountMode:line.discountMode,discountValue:line.discountValue,itemId:exactText(line.itemId,128),name:exactText(line.name,500),unit:exactText(line.unit,40)};});
  const cmd=parseQuotationDraft({id:row.id,customerCode:customer.code,notes:row.notes??"",vatEnabled:row.vatRatePercent===10,lines:stored.map(({sku,quantity,unitPrice,discountMode,discountValue})=>({sku,quantity,unitPrice,discountMode,discountValue}))});
  const pricing=calculateQuotation(cmd), old=record(snapshot.pricing);
  for(const key of ["grossTotal","discountTotal","netTotal","vatRate","vatAmount","total"] as const)if(old[key]!==pricing[key])return fail("مبلغ سند با محاسبه مجدد تطابق ندارد.");
  if(!Array.isArray(old.lines)||old.lines.length!==pricing.lines.length)return fail("مبالغ اقلام ناقص است.");
  const lines=cmd.lines.map((line,i)=>{
    const db=row.lines[i], saved=stored[i], price=pricing.lines[i], previous=record((old.lines as unknown[])[i]);
    validateQuoteUnit(line.quantity,saved.unit);
    if(db.lineNumber!==i+1||db.itemId!==saved.itemId||db.quantity.toString()!==line.quantity||db.unitPrice.toString()!==line.unitPrice||db.discountPercent.toString()!==(line.discountMode==="PERCENT"?line.discountValue:"0")||(db.discountAmount?.toString()??null)!==(line.discountMode==="AMOUNT"?line.discountValue:null)||previous.gross!==price.gross||previous.discount!==price.discount||previous.net!==price.net)return fail("اقلام سند با نسخه قیمت‌گذاری تطابق ندارند.");
    return {...line,itemId:saved.itemId,name:saved.name,unit:saved.unit};
  });
  const customerName=exactText(customer.name,500);
  const issued=row.status!=="DRAFT"?record(snapshot.issued):null;
  if(issued&&(issued.at!==row.issueDate.toISOString()||issued.quoteNumber!==row.quoteNumber||issued.notes!==(row.notes??"")||issued.customerId!==row.customerId||typeof issued.by!=="string"))return fail("شواهد صدور سند نامعتبر است.");
  if(!issued&&snapshot.issued!==undefined)return fail("وضعیت صدور سند ناسازگار است.");
  if(!issued&&snapshot.legal!==undefined)return fail("پیش‌نویس نباید دارای نسخه حقوقی صادرشده باشد.");
  const legal=snapshot.legal===undefined?undefined:parseLegal(snapshot.legal);
  return {cmd,pricing,lines,customerName,createdBy:snapshot.createdBy,fingerprint:snapshot.fingerprint,issuedAt:issued?row.issueDate.toISOString():null,...(legal?{legal}:{})};
}
async function getRow(tx:Prisma.TransactionClient,id:string) {
  const row=await tx.quotation.findUnique({where:{id},select});
  if(!row)return fail("پیش‌فاکتور یافت نشد.",404);
  return row;
}
async function resolve(tx:Prisma.TransactionClient,cmd:QuotationDraft) {
  const customer=await tx.customer.findFirst({where:{code:cmd.customerCode,isActive:true},select:{id:true,code:true,name:true,...buyerLegalSelect}});
  if(!customer)return fail("مشتری فعال یافت نشد.",404);
  const skus=[...new Set(cmd.lines.map(line=>line.sku))];
  const items=await tx.item.findMany({where:{sku:{in:skus},isActive:true,itemType:"FINISHED_GOOD"},select:{id:true,sku:true,name:true,baseUnit:true},take:skus.length});
  const map=new Map(items.map(item=>[item.sku,item]));
  const lines=cmd.lines.map(line=>{const item=map.get(line.sku);if(!item)return fail("کالای نهایی فعال یافت نشد: "+line.sku,404);validateQuoteUnit(line.quantity,item.baseUnit);return {...line,itemId:item.id,name:item.name,unit:item.baseUnit};});
  return {customer,lines};
}
function nextRevision(row:Row) {return new Date(Math.max(Date.now(),row.updatedAt.getTime()+1));}
function requireDraft(row:Row,expected:Date) {
  if(row.status!=="DRAFT"||row.salesOrder||row.updatedAt.getTime()!==expected.getTime())fail("پیش‌نویس تغییر کرده، صادر شده یا به سفارش متصل است؛ صفحه را تازه کنید.");
}
async function write<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>) {
  try{return await prisma.$transaction(fn,{isolationLevel:"Serializable",timeout:30000});}
  catch(error){if(typeof error==="object"&&error!==null&&"code" in error&&["P2002","P2003","P2034"].includes(String(error.code)))return fail("تعارض هم‌زمانی؛ صفحه را تازه کنید.");throw error;}
}
export async function readQuotationDocument(actor:string,rawId:unknown,forPrint:boolean|"preview"=false) {
  const id=identifier(rawId);
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    if(forPrint&&!await allowed(tx,actor,EXPORT))return fail("مجوز مستقل چاپ پیش‌فاکتور لازم است.",403);
    const row=await getRow(tx,id), doc=verify(row);
    if(forPrint===true&&!doc.issuedAt)return fail("فقط سند صادرشده قابل چاپ است.");
    if(forPrint==="preview"&&(row.status!=="DRAFT"||row.salesOrder||doc.issuedAt))return fail("پیش‌نمایش فقط برای پیش‌نویس ذخیره‌شده است.");
    const canEdit=row.status==="DRAFT"&&!row.salesOrder&&await allowed(tx,actor,UPDATE);
    const releaseCompatible=releaseQuoteLinesValid(doc.cmd.lines);
    const canIssue=row.status==="DRAFT"&&!row.salesOrder&&releaseCompatible&&await allowed(tx,actor,APPROVE);
    const exportAllowed=Boolean(forPrint)||await allowed(tx,actor,EXPORT);
    const canPrint=Boolean(doc.issuedAt)&&exportAllowed;
    const canPreview=row.status==="DRAFT"&&!row.salesOrder&&exportAllowed;
    let previewLegal:ReturnType<typeof parseLegal>|undefined;
    if(forPrint==="preview"){
      const buyer=await tx.customer.findFirst({where:{id:row.customerId,code:doc.cmd.customerCode,isActive:true},select:{name:true,...buyerLegalSelect}});
      if(!buyer||buyer.name!==doc.customerName)return fail("اطلاعات مشتری تغییر کرده است؛ پیش‌نویس را بازبینی و ذخیره کنید.");
      previewLegal=await captureLegal(tx,buyer);
    }
    return {...doc,...(previewLegal?{legal:previewLegal}:{}),quoteNumber:row.quoteNumber,status:row.status,revision:row.updatedAt.toISOString(),canEdit,canIssue,canPrint,canPreview,releaseCompatible};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}
export async function updateQuotationDraft(actor:string,raw:unknown,expectedRaw:unknown) {
  const cmd=parseQuotationDraft(raw), pricing=calculateQuotation(cmd), expected=revision(expectedRaw);
  validateReleaseQuoteLines(cmd.lines);
  return write(async tx=>{
    await requireWrite(tx,actor,UPDATE);
    const row=await getRow(tx,cmd.id);requireDraft(row,expected);
    const previous=verify(row), resolved=await resolve(tx,cmd);
    const changed=await tx.quotation.updateMany({where:{id:row.id,status:"DRAFT",updatedAt:expected,salesOrder:{is:null}},data:{customerId:resolved.customer.id,notes:cmd.notes||null,vatRatePercent:pricing.vatRate,updatedAt:nextRevision(row),pricingSnapshot:{version:1,createdBy:previous.createdBy,fingerprint:previous.fingerprint,customer:{code:resolved.customer.code,name:resolved.customer.name},lines:resolved.lines,pricing}}});
    if(changed.count!==1)return fail("نسخه پیش‌نویس تغییر کرده است.");
    await tx.quotationLine.deleteMany({where:{quotationId:row.id}});
    await tx.quotationLine.createMany({data:resolved.lines.map((line,index)=>({quotationId:row.id,lineNumber:index+1,itemId:line.itemId,quantity:line.quantity,unitPrice:line.unitPrice,discountPercent:line.discountMode==="PERCENT"?line.discountValue:"0",discountAmount:line.discountMode==="AMOUNT"?line.discountValue:null}))});
    await tx.auditLog.create({data:{actorUserId:actor,action:"QUOTATION_DRAFT_UPDATE",entityType:"Quotation",entityId:row.id,details:{previousRevision:expected.toISOString(),previousCustomerId:row.customerId,previousNotes:previous.cmd.notes,previousLines:previous.lines,previousPricing:previous.pricing,nextCustomerId:resolved.customer.id,nextNotes:cmd.notes,nextLines:resolved.lines,nextPricing:pricing}}});
    return {id:row.id};
  });
}
export async function issueQuotation(actor:string,rawId:unknown,expectedRaw:unknown) {
  const id=identifier(rawId),expected=revision(expectedRaw);
  return write(async tx=>{
    await requireWrite(tx,actor,APPROVE);
    const row=await getRow(tx,id);requireDraft(row,expected);
    const doc=verify(row);
    validateReleaseQuoteLines(doc.cmd.lines);
    const resolved=await resolve(tx,doc.cmd);
    if(doc.pricing.total==="0")return fail("صدور سند با مبلغ صفر مجاز نیست.");
    if(row.customerId!==resolved.customer.id||doc.customerName!==resolved.customer.name||doc.lines.some((line,i)=>line.itemId!==resolved.lines[i].itemId||line.name!==resolved.lines[i].name||line.unit!==resolved.lines[i].unit))return fail("اطلاعات پایه تغییر کرده است؛ پیش‌نویس را بازبینی و ذخیره کنید.");
    const legal=await captureLegal(tx,resolved.customer);
    const now=new Date();
    const issued={at:now.toISOString(),by:actor,notes:doc.cmd.notes,quoteNumber:row.quoteNumber,customerId:row.customerId};
    const changed=await tx.quotation.updateMany({where:{id,status:"DRAFT",updatedAt:expected,salesOrder:{is:null}},data:{status:"SENT",issueDate:now,updatedAt:nextRevision(row),pricingSnapshot:{version:1,createdBy:doc.createdBy,fingerprint:doc.fingerprint,customer:{code:doc.cmd.customerCode,name:doc.customerName},lines:doc.lines,pricing:doc.pricing,issued,legal}}});
    if(changed.count!==1)return fail("نسخه پیش‌فاکتور تغییر کرده است.");
    await tx.auditLog.create({data:{actorUserId:actor,action:"QUOTATION_ISSUE",entityType:"Quotation",entityId:id,details:{...issued,previousRevision:expected.toISOString(),pricing:doc.pricing}}});
    return {id};
  });
}
export async function searchQuotationOptions(actor:string,kind:unknown,rawQuery:unknown) {
  if((kind!=="customer"&&kind!=="item")||typeof rawQuery!=="string"||rawQuery.length>100||/[\x00-\x1f\x7f]/.test(rawQuery)||rawQuery.trim().length<2)return fail("برای جست‌وجو حداقل دو نویسه وارد کنید.",400);
  const q=rawQuery.trim();
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    if(!await allowed(tx,actor,QUOTE_CREATE)&&!await allowed(tx,actor,UPDATE))return fail("مجوز ثبت یا ویرایش لازم است.",403);
    if(kind==="customer")return tx.customer.findMany({where:{isActive:true,OR:[{code:{contains:q,mode:"insensitive"}},{name:{contains:q,mode:"insensitive"}}]},select:{code:true,name:true},orderBy:[{name:"asc"},{id:"asc"}],take:20});
    const items=await tx.item.findMany({where:{isActive:true,itemType:"FINISHED_GOOD",OR:[{sku:{contains:q,mode:"insensitive"}},{name:{contains:q,mode:"insensitive"}}]},select:{sku:true,name:true},orderBy:[{name:"asc"},{id:"asc"}],take:20});
    return items.map(item=>({code:item.sku,name:item.name}));
  },{isolationLevel:"RepeatableRead",timeout:20000});
}
export async function readIssuedQuotations(actor:string,page:number) {
  if(!Number.isInteger(page)||page<1||page>9999)return fail("صفحه نامعتبر است.",400);
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor);
    const where:Prisma.QuotationWhereInput={status:{in:["SENT","CONVERTED"]},vatRatePercent:{not:null}};
    const count=await tx.quotation.count({where}),pages=Math.max(1,Math.ceil(count/25)),current=Math.min(page,pages);
    const rows=await tx.quotation.findMany({where,select:{id:true,quoteNumber:true,issueDate:true},orderBy:[{issueDate:"desc"},{id:"desc"}],skip:(current-1)*25,take:25});
    return {rows,count,pages,page:current};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}

// Shared immutable document validation for the independently authorized accounting desk.
export { select as quotationDocumentSelect, verify as verifyQuotationDocumentRow };
