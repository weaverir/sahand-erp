import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { readApsDeviationInTransaction } from "@/modules/production/aps-deviation-service";
import { summarizeSipeDeviation } from "@/modules/production/sipe-dashboard-policy";
import { parseRate, parseCapacityRange } from "@/modules/production/operation-standard-policy";

export class SalesProductionVisibilityError extends Error {
  constructor(message: string, public readonly statusCode = 403) { super(message); }
}
const BASE = ["sales.sales_order.view", "production.work_order.view", "items.items.view"] as const;
const LIMIT = 30;
async function allowed(tx: Prisma.TransactionClient, actor: string, keys: readonly string[], explicit = false) {
  for (const permission of keys) {
    const grant = await checkPermission({ userId: actor, permission }, tx);
    if (!grant.allowed || !grant.scopes.includes("ALL") || (explicit && grant.isSystemAdmin)) return false;
  }
  return true;
}
const iso = (value: Date | null) => value?.toISOString() ?? null;

/** Read-only snapshot. No new planning, reservation, or execution policy. */
export async function readSalesProductionVisibility(actor: string, query: {q: string; page: number}) {
  const base = await prisma.$transaction(async tx => {
    if (!await allowed(tx, actor, BASE)) throw new SalesProductionVisibilityError("مجوز سراسری فروش، تولید و کالا لازم است.");
    const now = new Date();
    const apsAccess = await allowed(tx, actor, [...BASE,"production.aps.view"], true);
    const incomingFilter: Prisma.SalesProductionReviewWhereInput = { release: { is: null }, salesOrder: { status: "CONFIRMED" }, stage: { in: ["PRODUCTION_PENDING", "SCHEDULE_PROPOSED"] } };
    const active: Prisma.WorkOrderWhereInput = { status: { in: ["PLANNED", "RELEASED", "IN_PROGRESS", "PAUSED"] } };
    const where: Prisma.WorkOrderWhereInput = { AND: [active, query.q ? { OR: [
      { orderNumber: { contains: query.q, mode: "insensitive" } },
      { productProfile: { item: { sku: { contains: query.q, mode: "insensitive" } } } },
      { productProfile: { item: { name: { contains: query.q, mode: "insensitive" } } } },
      { salesOrderLine: { salesOrder: { orderNumber: { contains: query.q, mode: "insensitive" } } } },
    ] } : {}] };
    const [waiting, proposed, counts, total, incoming, machines, standards] = await Promise.all([
      tx.salesProductionReview.count({where: {...incomingFilter, stage: "PRODUCTION_PENDING"}}),
      tx.salesProductionReview.count({where: {...incomingFilter, stage: "SCHEDULE_PROPOSED"}}),
      tx.workOrder.groupBy({by:["status"], where:active, _count:{_all:true}}),
      tx.workOrder.count({where}),
      tx.salesProductionReview.findMany({where:incomingFilter, orderBy:[{createdAt:"asc"},{salesOrderId:"asc"}],take:LIMIT,select:{salesOrderId:true,stage:true,proposedStart:true,proposedDelivery:true,salesOrder:{select:{orderNumber:true,requestedDeliveryDate:true}}}}),
      tx.productionMachine.groupBy({by:["status"],_count:{_all:true}}),
      tx.productionOperationStandard.findMany({where:{status:"ACTIVE",activatedAt:{lte:now},approvedByUserId:{not:null},machine:{status:"ACTIVE"},routingStep:{routingVersion:{status:"APPROVED"}}},orderBy:[{machineId:"asc"},{routingStepId:"asc"},{id:"asc"}],take:401,select:{id:true,machineId:true,routingStepId:true,outputUnit:true,goodPerHour:true,minGoodPerHour:true,maxGoodPerHour:true,machine:{select:{code:true,name:true,workCenterCode:true}},routingStep:{select:{operationName:true,workCenterCode:true,outputUnit:true,routingVersion:{select:{productProfile:{select:{item:{select:{sku:true,name:true}}}}}}}}}}),
    ]);
    const pages = Math.max(1, Math.ceil(total / LIMIT));
    const page = Math.min(query.page, pages);
    const orders = await tx.workOrder.findMany({where,orderBy:[{plannedEndAt:"asc"},{id:"asc"}],skip:(page-1)*LIMIT,take:LIMIT,select:{id:true,orderNumber:true,status:true,plannedQuantity:true,plannedStartAt:true,plannedEndAt:true,actualStartAt:true,actualEndAt:true,productProfile:{select:{item:{select:{sku:true,name:true,baseUnit:true}}}},salesOrderLine:{select:{salesOrder:{select:{id:true,orderNumber:true}}}}}});
    // Fail closed on excessive or ambiguous capacity records; do not silently choose a version.
    const seen = new Set<string>();
    let capacityComplete = standards.length <= 400;
    const capacity = standards.flatMap(s => {
      const key = JSON.stringify([s.machineId,s.routingStepId]);
      if (seen.has(key)) capacityComplete = false;
      seen.add(key);
      if (s.routingStep.outputUnit !== s.outputUnit || (s.routingStep.workCenterCode && s.routingStep.workCenterCode !== s.machine.workCenterCode)) {capacityComplete = false; return [];}
      try {
        const rate = parseRate(s.goodPerHour.toString());
        const range = s.minGoodPerHour !== null && s.maxGoodPerHour !== null ? parseCapacityRange(s.minGoodPerHour.toString(),rate,s.maxGoodPerHour.toString()) : null;
        if ((s.minGoodPerHour === null) !== (s.maxGoodPerHour === null)) {capacityComplete = false; return [];}
        return [{id:s.id,machine:s.machine.name,code:s.machine.code,center:s.machine.workCenterCode,operation:s.routingStep.operationName,product:s.routingStep.routingVersion.productProfile.item,unit:s.outputUnit,rate,min:range?.minGoodPerHour??null,max:range?.maxGoodPerHour??null}];
      } catch {capacityComplete = false; return [];}
    });
    return {asOf:now.toISOString(),apsAccess,waiting,proposed,counts:counts.map(c=>({status:c.status,count:c._count._all})),machines:machines.map(c=>({status:c.status,count:c._count._all})),incoming:incoming.map(r=>({id:r.salesOrderId,number:r.salesOrder.orderNumber,stage:r.stage,requested:iso(r.salesOrder.requestedDeliveryDate),start:iso(r.proposedStart),delivery:iso(r.proposedDelivery)})),orders:orders.map(r=>({id:r.id,number:r.orderNumber,status:r.status,quantity:r.plannedQuantity.toString(),product:r.productProfile.item,sales:r.salesOrderLine?.salesOrder??null,start:iso(r.plannedStartAt),end:iso(r.plannedEndAt),actualStart:iso(r.actualStartAt),actualEnd:iso(r.actualEndAt)})),pagination:{page,pages,total},capacityComplete,capacity:capacityComplete?capacity:[]};
  },{isolationLevel:"RepeatableRead",timeout:15000});
  // APS has independent permission and a separate snapshot. Missing/invalid evidence is not zero.
  const aps = !base.apsAccess ? {state:"DENIED" as const} : await prisma.$transaction(async tx => {
    if (!await allowed(tx,actor,[...BASE,"production.aps.view"], true)) return {state:"DENIED" as const};
    const now = new Date();
    const evidence = await readApsDeviationInTransaction(tx,actor,now);
    const summary = summarizeSipeDeviation(evidence);
    const byBaseline = new Map(evidence.rows.map(r=>[r.baselineId,r] as const));
    const orders = summary.orders.flatMap(r=>{const source=byBaseline.get(r.baselineId); return source?[{...r,orderId:source.orderId,orderStatus:source.orderStatus,orderChanged:source.orderChanged}]:[];});
    return {state:"READY" as const,asOf:summary.asOf,orders,machines:summary.machines,reviewCount:summary.reviewCount,overdueOperations:summary.overdueOperations};
  },{isolationLevel:"RepeatableRead",timeout:30000}).catch(()=>({state:"UNAVAILABLE" as const}));
  return {...base,aps};
}
