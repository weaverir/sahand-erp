import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { BatchTraceError, TRACE_PERMISSIONS, TRACE_LIMITS, assertTraceLimit, parseBatchTraceQuery, reconcileBatch } from "./batch-trace-policy";
async function authorize(tx: Prisma.TransactionClient, actor: string) {
  for (const permission of TRACE_PERMISSIONS) { const grant = await checkPermission({ userId: actor, permission }, tx); if (!grant.allowed || !grant.scopes.includes("ALL")) throw new BatchTraceError("مجوز سراسری انبار و کالا لازم است.", 403); }
}
const batchSelect = { id:true, batchNumber:true, supplierBatchNumber:true, qualityStatus:true, createdAt:true, itemId:true } as const;
const locSelect = { id:true, code:true, name:true, isActive:true, warehouse:{select:{code:true,name:true,isActive:true}} } as const;
export async function readBatchTrace(actor: string, query: ReturnType<typeof parseBatchTraceQuery>) {
  return prisma.$transaction(async tx => {
    await authorize(tx,actor);
    const asOf = new Date().toISOString();
    if (!query.sku) return {asOf,item:null,batches:[],detail:null};
    const item = await tx.item.findUnique({where:{sku:query.sku},select:{id:true,sku:true,name:true,baseUnit:true,isActive:true}});
    if (!item) throw new BatchTraceError("کالا با این کد پیدا نشد.",404);
    if (!query.batch) {
      const batches = await tx.batch.findMany({where:{itemId:item.id},take:TRACE_LIMITS.batches+1,orderBy:[{createdAt:"desc"},{id:"asc"}],select:batchSelect});
      assertTraceLimit(batches.length, TRACE_LIMITS.batches);
      return {asOf,item,batches:batches.map(b=>({...b,createdAt:b.createdAt.toISOString()})),detail:null};
    }
    const batch = await tx.batch.findUnique({where:{itemId_batchNumber:{itemId:item.id,batchNumber:query.batch}},select:batchSelect});
    if (!batch) throw new BatchTraceError("بچ متعلق به این کالا پیدا نشد.",404);
    const [balances, movements, reservations] = await Promise.all([
      tx.stockBalance.findMany({where:{batchId:batch.id},take:TRACE_LIMITS.balances+1,select:{id:true,itemId:true,batchId:true,locationId:true,status:true,quantity:true}}),
      tx.stockMovement.findMany({where:{batchId:batch.id,status:"POSTED"},take:TRACE_LIMITS.movements+1,orderBy:[{postedAt:"desc"},{id:"asc"}],select:{id:true,itemId:true,batchId:true,sourceLocationId:true,destinationLocationId:true,status:true,movementType:true,quantity:true,postedAt:true,referenceType:true,referenceId:true}}),
      tx.stockReservation.findMany({where:{batchId:batch.id,isActive:true},take:TRACE_LIMITS.reservations+1,select:{id:true,itemId:true,batchId:true,locationId:true,isActive:true,quantity:true}}),
    ]);
    assertTraceLimit(balances.length,TRACE_LIMITS.balances);assertTraceLimit(movements.length,TRACE_LIMITS.movements);assertTraceLimit(reservations.length,TRACE_LIMITS.reservations);
    const mapped = movements.map(m=>({...m,quantity:m.quantity.toString(),postedAt:m.postedAt?.toISOString()??null}));
    const report = reconcileBatch({itemId:item.id,batchId:batch.id,unit:item.baseUnit,qualityStatus:batch.qualityStatus,balances:balances.map(b=>({...b,quantity:b.quantity.toString()})),movements:mapped,reservations:reservations.map(r=>({...r,quantity:r.quantity.toString()}))});
    const ids=report.rows.map(r=>r.locationId);
    const locations=ids.length?await tx.stockLocation.findMany({where:{id:{in:ids}},select:locSelect}):[];
    const byId=new Map(locations.map(l=>[l.id,l]));
    if(ids.some(id=>!byId.has(id)))throw new BatchTraceError("محل یکی از سوابق پیدا نشد.");
    return {asOf,item,batches:[],detail:{batch:{...batch,createdAt:batch.createdAt.toISOString()},...report,rows:report.rows.map(r=>({...r,location:byId.get(r.locationId)!})),movementCount:mapped.length,movements:mapped.slice(0,100)}};
  },{isolationLevel:"RepeatableRead",timeout:15000});
}
