import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/libs/prisma';
import { checkPermission } from '@/modules/permissions/access-control';
import { ApsError, APS_VIEW } from './aps-policy';
import { BASELINE_LIMIT } from './aps-baseline-policy';
import { analyzeDeviation, deviationPlans, DEVIATION_LIMIT, planningAlerts } from './aps-deviation-policy';

export async function readApsDeviation(actor:string){
  return prisma.$transaction(tx=>readApsDeviationInTransaction(tx,actor,new Date()),{isolationLevel:'RepeatableRead',timeout:30000});
}

export async function readApsDeviationInTransaction(tx:Prisma.TransactionClient,actor:string,now:Date){
    for(const permission of ['production.work_order.view',APS_VIEW]){
      const g=await checkPermission({userId:actor,permission},tx);
      if(!g.allowed||!g.scopes.includes('ALL'))throw new ApsError('مجوز سراسری برنامه‌ریزی لازم است.',403);
    }
    const records=await tx.productionApsBaseline.findMany({where:{revokedAt:null},take:BASELINE_LIMIT+1,orderBy:[{finishAt:'asc'},{id:'asc'}],select:{id:true,workOrderId:true,approvedAt:true,firstAt:true,finishAt:true,evidence:true,workOrder:{select:{orderNumber:true,status:true,plannedQuantity:true,plannedEndAt:true}}}});
    const baselines=records.map(b=>({...b,workOrder:{...b.workOrder,plannedQuantity:b.workOrder.plannedQuantity.toString()}}));
    const ids=deviationPlans(baselines,now).flatMap(p=>[...p.groups.keys()]);
    if(!ids.length)return analyzeDeviation(baselines,[],[],now);
    const [kits,handoffs]=await Promise.all([
      tx.materialIssueKit.findMany({where:{id:{in:ids}},take:DEVIATION_LIMIT+1,select:{id:true,workOrderId:true,sequence:true,targetFinishedPieces:true,status:true,acceptedAt:true,_count:{select:{stationHandoffs:true,finishedReceipts:true,materialReturns:true}}}}),
      tx.productionStationHandoff.findMany({where:{kitId:{in:ids}},take:DEVIATION_LIMIT+1,select:{id:true,kitId:true,routingStepId:true,assignmentId:true,sequence:true,status:true,inputUnit:true,outputUnit:true,inputQuantity:true,goodQuantity:true,rejectedQuantity:true,acceptedByUserId:true,submittedByUserId:true,verifiedByUserId:true,acceptedAt:true,submittedAt:true,verifiedAt:true,assignment:{select:{machineId:true,operatorUserId:true,sessionId:true,routingStepId:true,session:{select:{workOrderId:true}}}}}}),
    ]);
    return analyzeDeviation(baselines,kits,handoffs.map(h=>({id:h.id,kitId:h.kitId,routingStepId:h.routingStepId,assignmentId:h.assignmentId,sequence:h.sequence,status:h.status,inputUnit:h.inputUnit,outputUnit:h.outputUnit,input:h.inputQuantity.toString(),good:h.goodQuantity?.toString()??null,rejected:h.rejectedQuantity?.toString()??null,acceptedByUserId:h.acceptedByUserId,submittedByUserId:h.submittedByUserId,verifiedByUserId:h.verifiedByUserId,acceptedAt:h.acceptedAt,submittedAt:h.submittedAt,verifiedAt:h.verifiedAt,assignment:h.assignment})),now);
}

export async function readPlanningAlerts(tx:Prisma.TransactionClient,actor:string,now:Date){
  return planningAlerts(await readApsDeviationInTransaction(tx,actor,now));
}
