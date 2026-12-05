import type { Prisma } from '@/generated/prisma/client';
import type { Rate, Slot } from './aps-policy';
import { ADAPTIVE_DAYS, ADAPTIVE_LIMIT, learnAdaptiveRates } from './aps-adaptive-policy.ts';

/** Called only after APS global authorization, in its existing repeatable-read transaction. */
export async function readAdaptiveRates(tx:Prisma.TransactionClient, slots:readonly Slot[], rates:readonly Rate[], now:Date) {
  if (!slots.length) return learnAdaptiveRates(slots,rates,[],now);
  const pairs=[...new Map(slots.map(s=>[s.standardId,{routingStepId:s.stepId,assignment:{machineId:s.machineId}}])).values()];
  const rows=await tx.productionStationHandoff.findMany({where:{status:'VERIFIED',acceptedAt:{gte:new Date(+now-ADAPTIVE_DAYS*86400000)},verifiedAt:{lte:now},materialReports:{some:{status:'VERIFIED'}},OR:pairs},
    orderBy:[{acceptedAt:'asc'},{id:'asc'}],take:ADAPTIVE_LIMIT+1,select:{id:true,routingStepId:true,status:true,outputUnit:true,goodQuantity:true,rejectedQuantity:true,acceptedAt:true,submittedAt:true,verifiedAt:true,
      assignment:{select:{machineId:true,routingStepId:true,sessionId:true,session:{select:{startsAt:true,endsAt:true}}}},_count:{select:{materialReports:{where:{status:'VERIFIED'}}}}}});
  return learnAdaptiveRates(slots,rates,rows.map(r=>({id:r.id,machineId:r.assignment.machineId,stepId:r.routingStepId,assignmentStepId:r.assignment.routingStepId,sessionId:r.assignment.sessionId,status:r.status,unit:r.outputUnit,good:r.goodQuantity?.toString()??null,rejected:r.rejectedQuantity?.toString()??null,start:r.acceptedAt,end:r.submittedAt,verifiedAt:r.verifiedAt,sessionStart:r.assignment.session.startsAt,sessionEnd:r.assignment.session.endsAt,verifiedReports:r._count.materialReports})),now);
}
