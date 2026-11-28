import type { Prisma } from "@/generated/prisma/client";
import { DailyTargetError } from "./daily-target-policy.ts";
import { buildImpactProof } from "./upstream-impact-policy.ts";
const fail=(m:string,s=409):never=>{throw new DailyTargetError(m,s);};
export const impactStageSelect={id:true,kitId:true,sequence:true,status:true,assignmentId:true,routingStepId:true,inputUnit:true,outputUnit:true,inputQuantity:true,goodQuantity:true,rejectedQuantity:true,acceptedAt:true,submittedAt:true,verifiedAt:true,acceptedByUserId:true,submittedByUserId:true,verifiedByUserId:true,
 routingStep:{select:{sequence:true,routingVersionId:true,inputUnit:true,outputUnit:true,incomingMultiplier:true}},
 kit:{select:{status:true,workOrderId:true,targetFinishedPieces:true,workOrder:{select:{routingVersionId:true}}}},
 assignment:{select:{operatorUserId:true,routingStepId:true,session:{select:{workOrderId:true,supervisorUserId:true,startsAt:true,endsAt:true}}}},
 materialReports:{take:1,orderBy:{revision:"desc" as const},select:{id:true,status:true,reportedByUserId:true,reviewedByUserId:true,reviewedAt:true}}
} as const;
export const impactDowntimeSelect={id:true,assignmentId:true,status:true,reason:true,startsAt:true,endsAt:true,reportedByUserId:true,decidedByUserId:true,decidedAt:true} as const;
const targetSelect={id:true,assignmentId:true,revision:true,quantity:true,operatorUserId:true,outputUnit:true,startsAt:true,endsAt:true} as const;
// Shared bounded source loader, used by report and review within their own transaction.
export async function loadImpactProofs(tx:Prisma.TransactionClient,assignmentId:string,now:Date){
 const target=await tx.productionDailyTarget.findFirst({where:{assignmentId},orderBy:{revision:"desc"},select:targetSelect});
 if(!target)return [];
 const own=await tx.productionStationHandoff.findMany({where:{assignmentId},select:impactStageSelect,take:301});
 if(own.length>300)return fail("سقف شواهد اثر ضایعات.",422);
 const kits=[...new Set(own.filter(h=>h.sequence>1).map(h=>h.kitId))];if(!kits.length)return [];
 const [all,downs]=await Promise.all([
  tx.productionStationHandoff.findMany({where:{kitId:{in:kits}},select:impactStageSelect,take:3001}),
  tx.productionMachineDowntime.findMany({where:{assignmentId},select:impactDowntimeSelect,take:101})
 ]);
 if(all.length>3000||downs.length>100)return fail("سقف شواهد اثر ضایعات.",422);
 const proofs=own.filter(h=>h.sequence>1).map(h=>buildImpactProof(h,all,target,downs,now)).filter(p=>p!==null);
 if(!proofs.length)return [];
 const history=await tx.productionUpstreamImpact.findMany({where:{handoffId:{in:proofs.map(p=>p.handoffId)}},orderBy:[{revision:"desc"},{id:"desc"}],take:3001});
 if(history.length>3000)return fail("سقف سوابق بررسی اثر ضایعات.",422);
 return proofs.map(proof=>({proof,record:history.find(r=>r.handoffId===proof.handoffId)??null}));
}
