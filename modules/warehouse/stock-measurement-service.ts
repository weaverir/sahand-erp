import "server-only";
import { prisma } from "@/libs/prisma";
import { assertMeasurementMethodForUnit, buildMeasurementPosition, MEASURABLE_UNITS, verifiedMeasurementRemaining, type MeasurementDraft } from "./stock-measurement-policy";

export class StockMeasurementError extends Error {
  constructor(message: string, public readonly statusCode=409) {super(message);this.name="StockMeasurementError";}
}
const TX_OPTIONS = { isolationLevel: "Serializable" as const, timeout: 16000 };
const prismaCode=(error:unknown,code:string)=>typeof error==="object"&&error!==null&&"code" in error&&error.code===code;

/** Only physically measured, quality-approved, positive balances are listed as candidates. */
export async function getStockMeasurementOverview() {
  const [balances, measurements] = await Promise.all([
    prisma.stockBalance.findMany({ where: { status:"AVAILABLE",quantity:{gt:0},batchId:{not:null},batch:{qualityStatus:"APPROVED"},item:{isActive:true,baseUnit:{in:["METER","KILOGRAM","GRAM","LITER"]}} },
      take:150,orderBy:[{updatedAt:"desc"},{id:"desc"}],select:{id:true,itemId:true,batchId:true,quantity:true,updatedAt:true,
        item:{select:{sku:true,name:true,baseUnit:true}},batch:{select:{batchNumber:true}},location:{select:{name:true,warehouse:{select:{name:true}}}}} }),
    prisma.stockMeasurement.findMany({orderBy:[{createdAt:"desc"},{id:"desc"}],take:100,select:{
      id:true,stockBalanceId:true,status:true,measuredQuantity:true,verifiedRemaining:true,unverifiedBookQuantity:true,method:true,instrumentCode:true,evidenceReference:true,notes:true,
      measuredByUserId:true,reviewedByUserId:true,reviewedAt:true,reviewNote:true,createdAt:true,unit:true,
      item:{select:{sku:true,name:true}},batch:{select:{batchNumber:true}}
    }}),
  ]);
  const activeCertificates=await prisma.stockMeasurement.findMany({
    where:{stockBalanceId:{in:balances.map(row=>row.id)},status:{in:["PENDING","APPROVED"]}},
    select:{stockBalanceId:true,status:true,verifiedRemaining:true,unverifiedBookQuantity:true},
  });
  const activeMap=new Map(activeCertificates.map(row=>[row.stockBalanceId,row]));
  return {
    balances:balances.map(row=>({stockBalanceId:row.id,itemId:row.itemId,batchId:row.batchId,bookQuantity:row.quantity.toString(),unit:row.item.baseUnit,
      itemName:row.item.name,sku:row.item.sku,batchNumber:row.batch?.batchNumber??"",locationName:`${row.location.warehouse.name} / ${row.location.name}`,
      hasOpenMeasurement:activeMap.has(row.id),
      certifiedQuantity:verifiedMeasurementRemaining(row.quantity.toString(),activeMap.get(row.id) ? {
        status:"APPROVED",verifiedRemaining:activeMap.get(row.id)!.verifiedRemaining?.toString()??null,unverifiedBookQuantity:activeMap.get(row.id)!.unverifiedBookQuantity?.toString()??null,
      }:null),
    })),
    measurements:measurements.map(row=>({ ...row,
      measuredQuantity:row.measuredQuantity.toString(),verifiedRemaining:row.verifiedRemaining?.toString()??null,
      unverifiedBookQuantity:row.unverifiedBookQuantity?.toString()??null,reviewedAt:row.reviewedAt?.toISOString()??null,createdAt:row.createdAt.toISOString(),
      itemName:row.item.name,sku:row.item.sku,batchNumber:row.batch.batchNumber,
    })),
  };
}

/** Request records evidence, never increases stock or releases it automatically. */
export async function requestStockMeasurement(input:MeasurementDraft, actorId:string) {
  for(let attempt=0;attempt<3;attempt++){
    try {
      return await prisma.$transaction(async tx=>{
        const balance=await tx.stockBalance.findUnique({where:{id:input.stockBalanceId},select:{
          id:true,itemId:true,batchId:true,locationId:true,status:true,quantity:true,updatedAt:true,
          item:{select:{baseUnit:true,isActive:true}},batch:{select:{qualityStatus:true,itemId:true}},
          location:{select:{isActive:true,warehouse:{select:{isActive:true}}}},
        }});
        if(!balance||!balance.batchId||!balance.batch||balance.batch.itemId!==balance.itemId)throw new StockMeasurementError("موجودی بچ معتبر پیدا نشد.",404);
        if(!MEASURABLE_UNITS.has(balance.item.baseUnit)||!balance.item.isActive)throw new StockMeasurementError("این سند برای کالای متری، وزنی یا حجمی فعال است.");
        try{assertMeasurementMethodForUnit(balance.item.baseUnit,input.method);}catch(error){throw new StockMeasurementError(error instanceof Error?error.message:"روش اندازه‌گیری مناسب کالا نیست.",400);}
        if(balance.status!=="AVAILABLE"||balance.batch.qualityStatus!=="APPROVED"||!balance.location.isActive||!balance.location.warehouse.isActive||balance.quantity.lte(0))throw new StockMeasurementError("بچ باید آزاد، تأییدکیفی و دارای موجودی مثبت در محل فعال باشد.");
        const [other,committed]=await Promise.all([
          tx.stockMeasurement.count({where:{stockBalanceId:balance.id,status:{in:["PENDING","APPROVED"]}}}),
          tx.stockReservation.count({where:{itemId:balance.itemId,locationId:balance.locationId,batchId:balance.batchId,isActive:true}}),
        ]);
        if(other)throw new StockMeasurementError("برای این مانده، اندازه‌گیری باز یا تأییدشده وجود دارد؛ ثبت تکراری ممنوع است.");
        if(committed)throw new StockMeasurementError("مانده دارای رزرو فعال است؛ قبل از اندازه‌گیری باید تعیین تکلیف شود.");
        const measurement=await tx.stockMeasurement.create({data:{
          stockBalanceId:balance.id,itemId:balance.itemId,batchId:balance.batchId,locationId:balance.locationId,unit:balance.item.baseUnit,
          measuredQuantity:input.measuredQuantity,ledgerAtMeasurement:balance.quantity,balanceUpdatedAt:balance.updatedAt,
          method:input.method,instrumentCode:input.instrumentCode,evidenceReference:input.evidenceReference,notes:input.notes,
          measuredByUserId:actorId,status:"PENDING",
        },select:{id:true,status:true}});
        await tx.auditLog.create({data:{actorUserId:actorId,action:"STOCK_MEASUREMENT_RECORDED",entityType:"StockMeasurement",entityId:measurement.id,
          details:{stockBalanceId:balance.id,batchId:balance.batchId,measuredQuantity:input.measuredQuantity,unit:balance.item.baseUnit,evidenceReference:input.evidenceReference}}});
        return measurement;
      },TX_OPTIONS);
    }catch(error){
      if(prismaCode(error,"P2002"))throw new StockMeasurementError("سند هم‌زمان برای این مانده ثبت شده است.");
      if(prismaCode(error,"P2034")){if(attempt<2)continue;throw new StockMeasurementError("تداخل هم‌زمان ثبت اندازه‌گیری؛ دوباره تلاش کنید.");}
      throw error;
    }
  }
  throw new StockMeasurementError("ثبت اندازه‌گیری ممکن نشد.");
}

export async function decideStockMeasurement(id:string, decision:{decision:"APPROVED"|"REJECTED";note:string}, actorId:string) {
  for(let attempt=0;attempt<3;attempt++){
    try {
      return await prisma.$transaction(async tx=>{
        const row=await tx.stockMeasurement.findUnique({where:{id},select:{
          id:true,status:true,measuredByUserId:true,stockBalanceId:true,itemId:true,batchId:true,locationId:true,measuredQuantity:true,ledgerAtMeasurement:true,
          balanceUpdatedAt:true,unit:true,balance:{select:{id:true,itemId:true,batchId:true,locationId:true,quantity:true,updatedAt:true,status:true,
            batch:{select:{qualityStatus:true}},location:{select:{isActive:true,warehouse:{select:{isActive:true}}}}}},
        }});
        if(!row)throw new StockMeasurementError("سند اندازه‌گیری پیدا نشد.",404);
        if(row.status!=="PENDING")throw new StockMeasurementError("این اندازه‌گیری قبلاً تعیین تکلیف شده است.");
        if(row.measuredByUserId===actorId)throw new StockMeasurementError("ثبت‌کننده اندازه‌گیری نمی‌تواند آن را تأیید یا رد کند.");
        let position:null|ReturnType<typeof buildMeasurementPosition>=null;
        if(decision.decision==="APPROVED"){
          const b=row.balance;
          if(!b||b.itemId!==row.itemId||b.batchId!==row.batchId||b.locationId!==row.locationId||b.status!=="AVAILABLE"||
            b.batch?.qualityStatus!=="APPROVED"||!b.location.isActive||!b.location.warehouse.isActive||
            b.updatedAt.getTime()!==row.balanceUpdatedAt.getTime()||!b.quantity.equals(row.ledgerAtMeasurement))
            throw new StockMeasurementError("مانده انبار از زمان اندازه‌گیری تغییر کرده؛ تأیید ممنوع است و باید دوباره اندازه‌گیری شود.");
          const activeReservation=await tx.stockReservation.count({where:{itemId:row.itemId,batchId:row.batchId,locationId:row.locationId,isActive:true}});
          if(activeReservation)throw new StockMeasurementError("برای این موجودی رزرو فعال ثبت شده است؛ تأیید مسدود شد.");
          position=buildMeasurementPosition(row.measuredQuantity.toString(),b.quantity.toString());
        }
        const updated=await tx.stockMeasurement.updateMany({where:{id,status:"PENDING"},data:{status:decision.decision,reviewedByUserId:actorId,reviewedAt:new Date(),
          ...(position?{verifiedRemaining:position.verifiedRemaining,unverifiedBookQuantity:position.unverifiedBookQuantity}:{}),
          reviewNote:decision.note,
        }});
        if(updated.count!==1)throw new StockMeasurementError("این تصمیم هم‌زمان ثبت شده است.");
        await tx.auditLog.create({data:{actorUserId:actorId,action:"STOCK_MEASUREMENT_DECIDED",entityType:"StockMeasurement",entityId:id,
          details:{decision:decision.decision,verifiedRemaining:position?.verifiedRemaining??null,unverifiedBookQuantity:position?.unverifiedBookQuantity??null,
            excessNotPosted:position?.excessUnposted??null,decisionNote:decision.note}}});
        return {id,status:decision.decision,...(position??{})};
      },TX_OPTIONS);
    }catch(error){
      if(prismaCode(error,"P2034")){if(attempt<2)continue;throw new StockMeasurementError("تداخل هم‌زمان در تأیید اندازه‌گیری.");}
      throw error;
    }
  }
  throw new StockMeasurementError("ثبت تصمیم ناموفق بود.");
}
