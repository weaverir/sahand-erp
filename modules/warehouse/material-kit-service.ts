import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import {
  allocateMaterialBatches,
  assertIssuableBalance,
  getIssuableKit,
  KIT_CODE_PATTERN,
  KIT_REFERENCE_TYPE,
  KIT_MEASURED_UNIT_SET,
  KIT_ISSUE_UNIT_SET,
  type PrepareKitInput,
} from "./material-kit-policy";
import { parseStockDecimal, formatStockDecimal } from "./stock-availability-policy";
import { checkPermission } from "@/modules/permissions/access-control";
import { verifiedMeasurementRemaining } from "./stock-measurement-policy";

export class MaterialKitError extends Error {
  constructor(message: string, public readonly statusCode = 409) {
    super(message);
    this.name = "MaterialKitError";
  }
}
const OPTIONS = { isolationLevel: "Serializable" as const, timeout: 20000 };
const isPrismaCode = (error: unknown, code: string) => typeof error === "object" && error !== null && "code" in error && error.code === code;

const fields = {
  id: true, qrCode: true, status: true, sequence: true, targetFinishedPieces: true,
  receiverUserId: true, sourceLocationId: true, createdAt: true, issuedAt: true, acceptedAt: true,
  workOrder: { select: { orderNumber: true, id: true, status: true } },
  receiver: { select: { fullName: true, username: true } },
  sourceLocation: { select: { name: true, code: true, warehouse: { select: { name: true } } } },
  lines: { orderBy: { lineNumber: "asc" as const }, select: {
    id: true, itemId: true, batchId: true, quantity: true,
    item: { select: { name: true, sku: true, baseUnit: true } },
    batch: { select: { batchNumber: true } },
  } },
} as const;

function serializeKit(row: {
  id: string; qrCode: string; status: string; sequence: number; targetFinishedPieces: number;
  receiverUserId: string; sourceLocationId: string; createdAt: Date; issuedAt: Date | null; acceptedAt: Date | null;
  workOrder: { orderNumber: string; id: string; status: string };
  receiver: { fullName: string; username: string };
  sourceLocation: { name: string; code: string; warehouse: { name: string } };
  lines: { id: string; itemId: string; batchId: string; quantity: {toString():string}; item: {name:string;sku:string;baseUnit:string}; batch:{batchNumber:string} }[];
}) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(), issuedAt: row.issuedAt?.toISOString() ?? null,
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    lines: row.lines.map(line => ({...line, quantity: line.quantity.toString()})),
  };
}

/** Data is descriptive, never an authorization token. Authentication and receiver identity are checked on every action. */
export async function listMaterialKits(waitingOnly=false) {
  const rows = await prisma.materialIssueKit.findMany({ ...(waitingOnly?{where:{status:"WAITING_MATERIALS" as const}}:{}), orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 60, select: fields });
  return { kits: rows.map(serializeKit) };
}
export async function findScannedKit(qrCode: string, userId: string) {
  if (!KIT_CODE_PATTERN.test(qrCode)) throw new MaterialKitError("کد QR معتبر نیست.", 400);
  const row = await prisma.materialIssueKit.findFirst({ where: { qrCode, receiverUserId: userId }, select: fields });
  if (!row) throw new MaterialKitError("این کیت برای حساب کاربری شما ثبت نشده است.", 404);
  return serializeKit(row);
}

/** Prepare physical kit, atomically reserve by approved batch. No StockBalance or StockMovement is changed. */
export async function prepareMaterialKit(input: PrepareKitInput, actorUserId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(tx => prepareKitInTransaction(tx,input,actorUserId),OPTIONS);
    } catch (error) {
      if (isPrismaCode(error,"P2002")) throw new MaterialKitError("برای این دستور و شماره کیت قبلاً بسته ثبت شده است.");
      if (isPrismaCode(error,"P2034")) { if(attempt<2) continue; throw new MaterialKitError("تداخل هم‌زمان در رزرو بسته؛ مجدداً تلاش کنید."); }
      throw error;
    }
  }
  throw new MaterialKitError("آماده‌سازی کیت ناموفق بود.");
}

/** The caller owns the Serializable transaction and must authorize actor and receiver. */
export async function prepareKitInTransaction(tx: Prisma.TransactionClient,input: PrepareKitInput,actorUserId:string, options?: { allowIncomplete: true; topUpId?: string }) {
  const [order, location, receiver] = await Promise.all([
    tx.workOrder.findUnique({ where: { id: input.workOrderId }, select: {
      id:true,orderNumber:true,status:true,plannedQuantity:true,
      productProfile: { select: { item: { select: { baseUnit: true } } } },
      bomVersion: { select: { status:true, lines:{ orderBy:{sequence:"asc"}, select:{
        componentItemId:true, quantity:true, wastePercentage:true, isOptional:true,
        componentItem: { select: { sku:true,name:true,baseUnit:true,isActive:true } },
      } } } },
    } }),
    tx.stockLocation.findFirst({ where: { id: input.sourceLocationId, isActive: true, warehouse: { isActive: true } }, select: {id:true} }),
    tx.user.findFirst({ where: { id: input.receiverUserId, isActive: true, accessLevel: "ERP", employeeAssignments: {some:{status:"ACTIVE"}} }, select: {id:true} }),
  ]);
  if (!order) throw new MaterialKitError("دستور تولید وجود ندارد.", 404);
  if (!location) throw new MaterialKitError("محل انبار فعال نیست.");
  if (!receiver) throw new MaterialKitError("مسئول شیفت باید کاربر فعال سازمان با مسئولیت فعال باشد.");
  if (order.productProfile.item.baseUnit !== "PIECE") throw new MaterialKitError("کیت ۱۰۰تایی فقط برای محصول شمارشی تعریف می‌شود.");
  if (order.bomVersion.lines.some(line => line.isOptional || !line.componentItem.isActive)) throw new MaterialKitError("BOM دارای ماده اختیاری یا غیرفعال است.");
  let chosen;
  try {
    chosen = getIssuableKit({
      workOrderId:order.id, orderNumber:order.orderNumber, status:order.status,
      plannedQuantity:order.plannedQuantity.toString(), bomStatus:order.bomVersion.status,
      materials:order.bomVersion.lines.map(line => ({
        itemId:line.componentItemId, sku:line.componentItem.sku, name:line.componentItem.name,
        unit:line.componentItem.baseUnit, perFinishedUnit:line.quantity.toString(), wastePercentage:line.wastePercentage.toString(),
      })),
    }, input.sequence);
  } catch (error) { throw new MaterialKitError(error instanceof Error ? error.message : "برنامه کیت معتبر نیست."); }
  // Only this internal option can create incomplete kits. The public legacy prepare command stays strict.
  const existing=options?.topUpId ? await tx.materialIssueKit.findUnique({where:{id:options.topUpId},select:{id:true,qrCode:true,status:true,workOrderId:true,sequence:true,sourceLocationId:true,receiverUserId:true,targetFinishedPieces:true,lines:{orderBy:{lineNumber:"asc"},take:101,select:{lineNumber:true,itemId:true,batchId:true,quantity:true,reservation:{select:{itemId:true,batchId:true,locationId:true,referenceId:true,referenceType:true,isActive:true,quantity:true}}}}}}) : null;
  if(options?.topUpId&&(!existing||existing.status!=="WAITING_MATERIALS"||existing.workOrderId!==order.id||existing.sequence!==chosen.sequence||existing.sourceLocationId!==input.sourceLocationId||existing.receiverUserId!==input.receiverUserId||existing.targetFinishedPieces!==chosen.targetFinishedPieces||existing.lines.length>100))throw new MaterialKitError("هویت کیت ناقص یا وضعیت آن تغییر کرده است.");
  const held=new Map<string,bigint>();
  const requiredByItem=new Map(chosen.materials.map(m=>[m.itemId,m]));
  for(const [index,line] of (existing?.lines??[]).entries()){
    const m=requiredByItem.get(line.itemId), rr=line.reservation, q=parseStockDecimal(line.quantity.toString());
    if(!m||!KIT_ISSUE_UNIT_SET.has(m.unit)||q<=BigInt(0)||(!KIT_MEASURED_UNIT_SET.has(m.unit)&&q%BigInt(10000)!==BigInt(0))||line.lineNumber!==index+1||!rr.isActive||rr.referenceType!==KIT_REFERENCE_TYPE||rr.referenceId!==existing?.id||rr.itemId!==line.itemId||rr.batchId!==line.batchId||rr.locationId!==input.sourceLocationId||rr.quantity.toString()!==line.quantity.toString())throw new MaterialKitError("رزرو قبلی کیت نیازمند رسیدگی است.");
    held.set(line.itemId,(held.get(line.itemId)??BigInt(0))+q);
  }
  // Single source location and actual approved batches; otherwise abort entire preparation.
  const itemIds = chosen.materials.map(line => line.itemId);
  const balances = await tx.stockBalance.findMany({
    where: { locationId:input.sourceLocationId, status:"AVAILABLE", itemId:{in:itemIds}, quantity:{gt:0},
      batch:{ qualityStatus:"APPROVED" } },
    select: {id:true,itemId:true,batchId:true,quantity:true, batch:{select:{itemId:true,qualityStatus:true}}},
    orderBy: [{itemId:"asc"},{batchId:"asc"}],
    ...(options?{take:5001}:{}),
  });
  const reservations = await tx.stockReservation.findMany({
    where:{locationId:input.sourceLocationId, itemId:{in:itemIds},isActive:true},
    select:{itemId:true,batchId:true,quantity:true},
    ...(options?{take:5001}:{}),
  });
  // Certificates are tied to each exact stock balance, NOT to nominal batch or supplier data.
  const certificates = await tx.stockMeasurement.findMany({
    where:{stockBalanceId:{in:balances.map(row=>row.id)},status:"APPROVED"},
    select:{stockBalanceId:true,status:true,verifiedRemaining:true,unverifiedBookQuantity:true},
    ...(options?{take:5001}:{}),
  });
  const certificateByBalance=new Map(certificates.map(row=>[row.stockBalanceId,row]));
  const byItemBatch = new Map<string, bigint>();
  for (const r of reservations) {
    if (!r.batchId) throw new MaterialKitError("برای این کالا رزرو بدون بچ وجود دارد؛ تخصیص دقیق تا تعیین بچ مسدود است.");
    const key=`${r.itemId}:${r.batchId}`;
    const value=BigInt(r.quantity.mul(10000).toFixed(0));
    byItemBatch.set(key,(byItemBatch.get(key)??BigInt(0))+value);
  }
  // Recheck ALL batch commitments for this new path, including held lines with no remaining demand.
  if(options){
    if(balances.length>5000||reservations.length>5000||certificates.length>5000||certificateByBalance.size!==certificates.length)throw new MaterialKitError("سقف بررسی یا یکتایی سند اندازه‌گیری نقض شده است.");
    const verifiedByBatch=new Map<string,bigint>();
    for(const b of balances){
      const m=requiredByItem.get(b.itemId),key=`${b.itemId}:${b.batchId}`;
      if(!m||!b.batchId||b.batch?.itemId!==b.itemId||b.batch.qualityStatus!=="APPROVED"||verifiedByBatch.has(key))throw new MaterialKitError("هویت موجودی بچ نامعتبر است.");
      const c=certificateByBalance.get(b.id);
      const verified=KIT_MEASURED_UNIT_SET.has(m.unit)?verifiedMeasurementRemaining(b.quantity.toString(),c?{status:c.status,verifiedRemaining:c.verifiedRemaining?.toString()??null,unverifiedBookQuantity:c.unverifiedBookQuantity?.toString()??null}:null)??"0":b.quantity.toString();
      const n=parseStockDecimal(verified), reserved=byItemBatch.get(key)??BigInt(0);
      if(!KIT_MEASURED_UNIT_SET.has(m.unit)&&(n%BigInt(10000)!==BigInt(0)||reserved%BigInt(10000)!==BigInt(0)))throw new MaterialKitError("موجودی یا رزرو شمارشی اعشاری است.");
      verifiedByBatch.set(key,n);
    }
    for(const [key,n] of byItemBatch)if(n>(verifiedByBatch.get(key)??BigInt(0)))throw new MaterialKitError("رزرو قبلی بیش از موجودی معتبر است.");
  }
  const allocations: {itemId:string;batchId:string;quantity:string}[]=[];
  let complete=true;
  for(const material of chosen.materials) {
    try {
      const missing=parseStockDecimal(material.required)-(held.get(material.itemId)??BigInt(0));
      if(missing<BigInt(0))throw new MaterialKitError("رزرو قبلی بیشتر از نیاز BOM است.");
      if(missing===BigInt(0))continue;
      const selected = allocateMaterialBatches(formatStockDecimal(missing),material.unit,
        balances.filter(balance=>balance.itemId===material.itemId).map(balance=>{
          if (!balance.batchId || !balance.batch || balance.batch.itemId !== material.itemId) throw new MaterialKitError("هویت بچ موجودی مغایرت دارد.");
          const qtyReserved=byItemBatch.get(`${material.itemId}:${balance.batchId}`)??BigInt(0);
          const fraction=(qtyReserved%BigInt(10000)).toString().padStart(4,"0").replace(/0+$/,"");
          const verified = KIT_MEASURED_UNIT_SET.has(material.unit)
            ? verifiedMeasurementRemaining(balance.quantity.toString(), (()=>{
                const row=certificateByBalance.get(balance.id);
                return row?{status:row.status,verifiedRemaining:row.verifiedRemaining?.toString()??null,unverifiedBookQuantity:row.unverifiedBookQuantity?.toString()??null}:null;
              })()) : balance.quantity.toString();
          return {batchId:balance.batchId,available:verified??"0",reserved:`${qtyReserved/BigInt(10000)}${fraction?'.'+fraction:''}`,
            batchApproved:balance.batch.qualityStatus==="APPROVED",active:true,measurementVerified:verified!==null};
        }),options?.allowIncomplete===true);
      if(selected.reduce((n,row)=>n+parseStockDecimal(row.quantity),BigInt(0))!==missing)complete=false;
      allocations.push(...selected.map(row=>({itemId:material.itemId,...row})));
    } catch(error) { throw new MaterialKitError(`${material.name}: ${error instanceof Error?error.message:"موجودی کافی نیست."}`); }
  }
  if(existing&&!allocations.length&&!complete)throw new MaterialKitError("هنوز موجودی آزاد و تأییدشده جدیدی برای این کیت وجود ندارد.");
  if(options&&(existing?.lines.length??0)+allocations.length>100)throw new MaterialKitError("تعداد ردیف رزرو از سقف مجاز بیشتر است.");
  const kit=existing??await tx.materialIssueKit.create({ data: {
    qrCode:`KIT-${randomUUID()}`, workOrderId:order.id,sequence:chosen.sequence,targetFinishedPieces:chosen.targetFinishedPieces,
    sourceLocationId:input.sourceLocationId,receiverUserId:input.receiverUserId,preparedByUserId:actorUserId,status:complete?"PREPARED":"WAITING_MATERIALS",
  },select:{id:true,qrCode:true,status:true} });
  for(const [i,allocation] of allocations.entries()) {
    const reservation=await tx.stockReservation.create({data:{
      itemId:allocation.itemId,locationId:input.sourceLocationId,batchId:allocation.batchId,
      quantity:allocation.quantity, referenceType:KIT_REFERENCE_TYPE,referenceId:kit.id,isActive:true,
    },select:{id:true}});
    await tx.materialIssueKitLine.create({data:{
      kitId:kit.id,itemId:allocation.itemId,batchId:allocation.batchId,reservationId:reservation.id,
      quantity:allocation.quantity,lineNumber:(existing?.lines.length??0)+i+1,
    }});
  }
  if(existing){
    // Touch the kit row even for another partial top-up so concurrent operations conflict.
    const changed=await tx.materialIssueKit.updateMany({where:{id:existing.id,status:"WAITING_MATERIALS"},data:{status:complete?"PREPARED":"WAITING_MATERIALS",updatedAt:new Date()}});
    if(changed.count!==1)throw new MaterialKitError("کیت هم‌زمان تغییر کرده است.");
  }
  await tx.auditLog.create({data:{actorUserId,action:existing?"MATERIAL_KIT_TOPPED_UP":complete?"MATERIAL_KIT_PREPARED":"MATERIAL_KIT_WAITING",entityType:"MaterialIssueKit",entityId:kit.id,details:{workOrderId:order.id,sequence:chosen.sequence,receiverUserId:input.receiverUserId,sourceLocationId:input.sourceLocationId,lines:allocations.length,complete}}});
  return {id:kit.id,qrCode:kit.qrCode,status:complete?"PREPARED" as const:"WAITING_MATERIALS" as const};
}

/** Explicit retry on the same kit and location; no QR changes or release/reallocation of old holds. */
export async function topUpMaterialKit(id:string,actorUserId:string){
  try{return await prisma.$transaction(async tx=>{
    for(const permission of ["warehouse.stock.view","warehouse.goods_receipt.create","production.work_order.view"]){
      const g=await checkPermission({userId:actorUserId,permission},tx);
      if(!g.allowed||!g.scopes.includes("ALL"))throw new MaterialKitError("مجوز سراسری تکمیل کیت لازم است.",403);
    }
    const k=await tx.materialIssueKit.findUnique({where:{id},select:{id:true,status:true,workOrderId:true,sequence:true,sourceLocationId:true,receiverUserId:true}});
    if(!k||k.status!=="WAITING_MATERIALS")throw new MaterialKitError("کیت در انتظار مواد یافت نشد.");
    if(!(await checkPermission({userId:k.receiverUserId,permission:"production.work_order.view"},tx)).allowed)throw new MaterialKitError("تحویل‌گیرنده دیگر مجوز تولید ندارد.");
    return prepareKitInTransaction(tx,{workOrderId:k.workOrderId,sequence:k.sequence,sourceLocationId:k.sourceLocationId,receiverUserId:k.receiverUserId},actorUserId,{allowIncomplete:true,topUpId:id});
  },OPTIONS);}catch(error){if(isPrismaCode(error,"P2034")||isPrismaCode(error,"P2002"))throw new MaterialKitError("تداخل هم‌زمان؛ وضعیت کیت را تازه کنید.");throw error;}
}

/** Posted issue is atomic: stock - quantity, reservations deactivate, ledger movement POSTED, kit becomes ISSUED. */
export async function issueMaterialKit(id:string,actorUserId:string) {
  for (let attempt=0;attempt<3;attempt++) {
    try {
      return await prisma.$transaction(async tx=>{
        const kit=await tx.materialIssueKit.findUnique({where:{id},select:{
          id:true, status:true,workOrder:{select:{status:true}},sourceLocationId:true,receiverUserId:true,
          sourceLocation:{select:{isActive:true,warehouse:{select:{isActive:true}}}},
          receiver:{select:{isActive:true,accessLevel:true,employeeAssignments:{where:{status:"ACTIVE"},select:{id:true},take:1}}},
          lines:{select:{itemId:true,batchId:true,quantity:true,reservationId:true,item:{select:{baseUnit:true}},reservation:{select:{
            itemId:true,batchId:true,quantity:true,locationId:true,referenceId:true,referenceType:true,isActive:true,
          }}}},
        }});
        if(!kit)throw new MaterialKitError("کیت پیدا نشد.",404);
        if(kit.status!=="PREPARED")throw new MaterialKitError("این کیت دیگر آماده خروج از انبار نیست.");
        if(kit.receiverUserId===actorUserId)throw new MaterialKitError("صادرکننده حواله و دریافت‌کننده باید دو کاربر متفاوت باشند.");
        if(!kit.sourceLocation.isActive||!kit.sourceLocation.warehouse.isActive)throw new MaterialKitError("محل برداشت یا انبار غیرفعال است.");
        if(!kit.receiver.isActive||kit.receiver.accessLevel!=="ERP"||kit.receiver.employeeAssignments.length===0)throw new MaterialKitError("مسئول شیفت دیگر مسئولیت سازمانی فعال ندارد.");
        if(!["RELEASED","IN_PROGRESS"].includes(kit.workOrder.status))throw new MaterialKitError("دستور تولید لغو یا بسته شده است.");
        if(kit.lines.length===0)throw new MaterialKitError("بسته بدون مواد قابل صدور نیست.");
        if(await tx.stockMovement.count({where:{referenceType:KIT_REFERENCE_TYPE,referenceId:id}}))throw new MaterialKitError("برای این کیت گردش انبار قبلاً ثبت شده است.");
        const current=await tx.materialIssueKit.updateMany({where:{id,status:"PREPARED"},data:{status:"ISSUED",issuedAt:new Date(),issuedByUserId:actorUserId}});
        if(current.count!==1)throw new MaterialKitError("بسته قبلاً از انبار خارج شده است.");
        for(const line of kit.lines){
          const r=line.reservation;
          if(!r.isActive||r.itemId!==line.itemId||r.batchId!==line.batchId||r.locationId!==kit.sourceLocationId||r.referenceId!==kit.id||r.referenceType!==KIT_REFERENCE_TYPE||!r.quantity.equals(line.quantity))throw new MaterialKitError("هویت رزرو یا مقدار بسته تغییر کرده است.");
          const balance=await tx.stockBalance.findFirst({where:{itemId:line.itemId,batchId:line.batchId,locationId:kit.sourceLocationId,status:"AVAILABLE"},select:{id:true,quantity:true,batch:{select:{qualityStatus:true,itemId:true}}}});
          if(!balance||balance.batch?.itemId!==line.itemId||balance.batch?.qualityStatus!=="APPROVED")throw new MaterialKitError("موجودی بچ فاقد تأیید کیفیت یا نامعتبر است.");
          // Approved physical measurement is required for meter, mass and liquid stock.
          // Its remaining amount is decremented atomically with the book balance below.
          let certifiedId:string|null=null;
          let availableForIssue=balance.quantity.toString();
          if(KIT_MEASURED_UNIT_SET.has(line.item.baseUnit)){
            const cert=await tx.stockMeasurement.findFirst({where:{stockBalanceId:balance.id,status:"APPROVED"},
              select:{id:true,status:true,verifiedRemaining:true,unverifiedBookQuantity:true}});
            const certified=verifiedMeasurementRemaining(balance.quantity.toString(),cert?{
              status:cert.status,verifiedRemaining:cert.verifiedRemaining?.toString()??null,
              unverifiedBookQuantity:cert.unverifiedBookQuantity?.toString()??null,
            }:null);
            if(certified===null)throw new MaterialKitError("سند اندازه‌گیری تأییدشده معتبر یا همگام با مانده انبار نیست.");
            certifiedId=cert!.id;availableForIssue=certified;
          }
          const total=await tx.stockReservation.aggregate({where:{itemId:line.itemId,batchId:line.batchId,locationId:kit.sourceLocationId,isActive:true},_sum:{quantity:true}});
          try{assertIssuableBalance(availableForIssue,(total._sum.quantity??line.quantity).toString(),line.quantity.toString());}
          catch(error){throw new MaterialKitError(error instanceof Error?error.message:"موجودی کافی نیست.");}
          const updated=await tx.stockBalance.updateMany({where:{id:balance.id,status:"AVAILABLE",quantity:{gte:line.quantity}},data:{quantity:{decrement:line.quantity}}});
          if(updated.count!==1)throw new MaterialKitError("موجودی هم‌زمان تغییر کرده است.");
          if(certifiedId){
            const measured=await tx.stockMeasurement.updateMany({where:{id:certifiedId,status:"APPROVED",verifiedRemaining:{gte:line.quantity}},
              data:{verifiedRemaining:{decrement:line.quantity}}});
            if(measured.count!==1)throw new MaterialKitError("موجودی اندازه‌گیری‌شده هم‌زمان تغییر کرده است.");
          }
          const unreserved=await tx.stockReservation.updateMany({where:{id:line.reservationId,isActive:true},data:{isActive:false}});
          if(unreserved.count!==1)throw new MaterialKitError("رزرو بسته قبلاً مصرف یا آزاد شده است.");
          await tx.stockMovement.create({data:{
            itemId:line.itemId,batchId:line.batchId,sourceLocationId:kit.sourceLocationId,destinationLocationId:null,
            movementType:"ISSUE",quantity:line.quantity,status:"POSTED",postedAt:new Date(),
            referenceType:KIT_REFERENCE_TYPE,referenceId:kit.id,description:`Kit line ${line.reservationId}`,
          }});
        }
        await tx.auditLog.create({data:{actorUserId,action:"MATERIAL_KIT_ISSUED",entityType:"MaterialIssueKit",entityId:id,details:{movementCount:kit.lines.length,sourceLocationId:kit.sourceLocationId,status:"ISSUED"}}});
        return {id,status:"ISSUED" as const};
      },OPTIONS);
    }catch(error){
      if(isPrismaCode(error,"P2034")){if(attempt<2)continue;throw new MaterialKitError("تداخل در ثبت حواله؛ مجدداً تلاش کنید.");}
      throw error;
    }
  }
  throw new MaterialKitError("صدور حواله ناموفق بود.");
}

export async function acceptMaterialKit(id: string, qrCode: string, actorUserId: string) {
  if (!KIT_CODE_PATTERN.test(qrCode)) throw new MaterialKitError("کد QR معتبر نیست.",400);
  return prisma.$transaction(async tx=>{
    const kit=await tx.materialIssueKit.findFirst({where:{id,receiverUserId:actorUserId,qrCode},select:{id:true,status:true}});
    if(!kit)throw new MaterialKitError("این بسته به حساب شما تخصیص داده نشده است.",404);
    if(kit.status!=="ISSUED")throw new MaterialKitError("برای این بسته تأیید دریافت ممکن نیست.");
    const updated=await tx.materialIssueKit.updateMany({where:{id,status:"ISSUED",receiverUserId:actorUserId,qrCode},data:{status:"ACCEPTED",acceptedAt:new Date()}});
    if(updated.count!==1)throw new MaterialKitError("تأیید دریافت قبلاً ثبت شده است.");
    await tx.auditLog.create({data:{actorUserId,action:"MATERIAL_KIT_ACCEPTED",entityType:"MaterialIssueKit",entityId:id,details:{receiverUserId:actorUserId}}});
    return {id,status:"ACCEPTED" as const};
  },OPTIONS);
}

/** Cancellation only before posting, atomically releases this kit's reservations. */
export async function cancelPreparedKit(id:string,actorUserId:string) {
  return prisma.$transaction(async tx=>{
    const kit=await tx.materialIssueKit.findUnique({where:{id},select:{status:true,lines:{select:{reservationId:true,reservation:{select:{isActive:true,referenceType:true,referenceId:true}}}}}});
    if(!kit)throw new MaterialKitError("کیت پیدا نشد.",404);
    if(kit.status!=="PREPARED"&&kit.status!=="WAITING_MATERIALS")throw new MaterialKitError("فقط کیت آماده‌سازی‌شده و خارج‌نشده قابل لغو است.");
    const changed=await tx.materialIssueKit.updateMany({where:{id,status:kit.status},data:{status:"CANCELLED"}});
    if(changed.count!==1)throw new MaterialKitError("کیت هم‌زمان تغییر کرده است.");
    for(const line of kit.lines){
      if(!line.reservation.isActive||line.reservation.referenceId!==id||line.reservation.referenceType!==KIT_REFERENCE_TYPE)throw new MaterialKitError("رزرو کیت مغایرت دارد.");
      const released=await tx.stockReservation.updateMany({where:{id:line.reservationId,isActive:true},data:{isActive:false}});
      if(released.count!==1)throw new MaterialKitError("رزرو قبلاً آزاد شده است.");
    }
    await tx.auditLog.create({data:{actorUserId,action:"MATERIAL_KIT_CANCELLED",entityType:"MaterialIssueKit",entityId:id,details:{releasedReservations:kit.lines.length}}});
    return {id,status:"CANCELLED" as const};
  },OPTIONS);
}
