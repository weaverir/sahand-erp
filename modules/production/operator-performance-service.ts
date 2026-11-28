import "server-only";
import { prisma } from "@/libs/prisma";
import { checkPermission } from "@/modules/permissions/access-control";
import { evaluatePerformance, PerformanceError, PERFORMANCE_VIEW, type Observation } from "./operator-performance-policy";
import { ID } from "./execution-policy";

const LIMIT=300;
function dateOnly(value:string){const d=new Date(value+"T00:00:00Z");if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value||value<"2023-03-21")throw new PerformanceError("تاریخ میلادی معتبر لازم است.",400);return d;}
export function parsePerformanceQuery(p:URLSearchParams,now=new Date()){
  if([...p.keys()].some(k=>!["from","to","operator"].includes(k)||p.getAll(k).length!==1))throw new PerformanceError("فیلتر نامعتبر است.",400);
  const today=new Date(now.getTime()+210*60000).toISOString().slice(0,10);
  const to=p.get("to")??today,from=p.get("from")??new Date(dateOnly(to).getTime()-6*86400000).toISOString().slice(0,10);
  const first=dateOnly(from),last=dateOnly(to),operator=p.get("operator")??"";
  if(last<first||last.getTime()-first.getTime()>30*86400000||to>today||(operator&&!ID.test(operator)))throw new PerformanceError("بازه حداکثر ۳۱ روز، بدون تاریخ آینده، و شناسه معتبر لازم است.",400);
  return {from,to,first,last,operator};
}
const select={id:true,kitId:true,sequence:true,status:true,routingStepId:true,outputUnit:true,goodQuantity:true,rejectedQuantity:true,acceptedAt:true,submittedAt:true,verifiedAt:true,acceptedByUserId:true,submittedByUserId:true,verifiedByUserId:true,
  routingStep:{select:{sequence:true,operationName:true,routingVersionId:true,outputUnit:true,independentQcRequired:true,qualityPlan:{select:{required:true}}}},
  kit:{select:{status:true,workOrderId:true,workOrder:{select:{orderNumber:true,routingVersionId:true}}}},
  assignment:{select:{operatorUserId:true,machineId:true,routingStepId:true,operator:{select:{fullName:true}},machine:{select:{name:true}},session:{select:{startsAt:true,endsAt:true,workOrderId:true,supervisorUserId:true}},downtimes:{take:101,select:{startsAt:true,endsAt:true,status:true,reason:true,reportedByUserId:true,decidedByUserId:true,decidedAt:true}}}},
  qualityInspections:{take:2,orderBy:{revision:"desc" as const},select:{revision:true,released:true,method:true,proposedGood:true,proposedRejected:true,inspectorUserId:true,createdAt:true}},
  materialReports:{take:1,orderBy:{revision:"desc" as const},select:{status:true,reportedByUserId:true,reviewedByUserId:true,reviewedAt:true}},
} as const;
export async function readPerformance(actor:string,query:ReturnType<typeof parsePerformanceQuery>){
  return prisma.$transaction(async tx=>{
    const grants=await Promise.all(["production.work_order.view",PERFORMANCE_VIEW].map(permission=>checkPermission({userId:actor,permission},tx)));
    if(grants.some(g=>!g.allowed||!g.scopes.includes("ALL")))throw new PerformanceError("مجوز سراسری مشاهده عملکرد اپراتور لازم است.",403);
    // Work date is the approved production session's date, including overnight work.
    // Operator filter is applied only after comparison with the whole selected cohort.
    const data=await tx.productionStationHandoff.findMany({where:{assignment:{session:{workDate:{gte:query.first,lte:query.last}}}},select,orderBy:[{createdAt:"desc"},{id:"desc"}],take:LIMIT+1});
    if(data.length>LIMIT||data.some(r=>r.assignment.downtimes.length>100))throw new PerformanceError("حجم شواهد بیش از حد گزارش است؛ بازه کوتاه‌تری انتخاب کنید.");
    const rows:Observation[]=data.map(h=>{const a=h.assignment,r=h.routingStep,k=h.kit,report=h.materialReports[0];return {id:h.id,kitId:h.kitId,sequence:h.sequence,status:h.status,routingStepId:h.routingStepId,outputUnit:h.outputUnit,routeUnit:r.outputUnit,operatorId:a.operatorUserId,operatorName:a.operator.fullName,machineId:a.machineId,machineName:a.machine.name,operation:r.operationName,orderNumber:k.workOrder.orderNumber,acceptedAt:h.acceptedAt,submittedAt:h.submittedAt,verifiedAt:h.verifiedAt,acceptedBy:h.acceptedByUserId,submittedBy:h.submittedByUserId,verifiedBy:h.verifiedByUserId,sessionStart:a.session.startsAt,sessionEnd:a.session.endsAt,matchesOrderAndRoute:k.status==="ACCEPTED"&&a.session.workOrderId===k.workOrderId&&r.routingVersionId===k.workOrder.routingVersionId&&r.sequence===h.sequence&&(!a.routingStepId||a.routingStepId===h.routingStepId),good:h.goodQuantity?.toString()??null,rejected:h.rejectedQuantity?.toString()??null,downtimes:a.downtimes,qualityRequired:r.independentQcRequired||!!r.qualityPlan?.required,inspections:h.qualityInspections.map(q=>({...q,proposedGood:q.proposedGood.toString(),proposedRejected:q.proposedRejected.toString()})),materialSigned:!!report&&report.status==="VERIFIED"&&report.reportedByUserId===a.operatorUserId&&report.reviewedByUserId===a.session.supervisorUserId&&report.reviewedByUserId!==report.reportedByUserId&&!!report.reviewedAt};});
    const valid=rows.filter(r=>r.acceptedAt&&r.submittedAt&&Number.isFinite(r.acceptedAt.getTime())&&Number.isFinite(r.submittedAt.getTime())&&r.submittedAt>r.acceptedAt);
    const machineIds=[...new Set(valid.map(r=>r.machineId))];
    const standards=valid.length?await tx.productionOperationStandard.findMany({where:{OR:[...new Map(valid.map(r=>[JSON.stringify([r.machineId,r.routingStepId]),{machineId:r.machineId,routingStepId:r.routingStepId}])).values()],status:{in:["ACTIVE","RETIRED"]},activatedAt:{lte:new Date(Math.max(...valid.map(r=>r.acceptedAt!.getTime())))}},select:{id:true,machineId:true,routingStepId:true,version:true,status:true,outputUnit:true,goodPerHour:true,activatedAt:true,createdByUserId:true,approvedByUserId:true},take:3001}):[];
    const overlaps=valid.length?await tx.productionStationHandoff.findMany({where:{assignment:{machineId:{in:machineIds}},acceptedAt:{lt:new Date(Math.max(...valid.map(r=>r.submittedAt!.getTime())))},OR:[{submittedAt:null},{submittedAt:{gt:new Date(Math.min(...valid.map(r=>r.acceptedAt!.getTime())))}}]},select:{id:true,acceptedAt:true,submittedAt:true,assignment:{select:{machineId:true}}},take:3001}):[];
    if(standards.length>3000||overlaps.length>3000)throw new PerformanceError("تعداد نسخه‌های نرخ یا هم‌پوشانی بیش از حد گزارش است.");
    const result=evaluatePerformance(rows,standards.map(s=>({...s,goodPerHour:s.goodPerHour.toString()})),overlaps.map(h=>({id:h.id,acceptedAt:h.acceptedAt,submittedAt:h.submittedAt,machineId:h.assignment.machineId})));
    const operators=[...new Map(rows.map(r=>[r.operatorId,{id:r.operatorId,name:r.operatorName}])).values()].sort((a,b)=>a.name.localeCompare(b.name,"fa"));
    const details=result.details.filter(r=>!query.operator||r.operatorId===query.operator),groups=result.groups.filter(r=>!query.operator||r.operatorId===query.operator);
    return {operators,details,groups,total:details.length,scored:details.filter(r=>r.reason===null).length};
  },{isolationLevel:"RepeatableRead",timeout:15000});
}
