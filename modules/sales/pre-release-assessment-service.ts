import 'server-only';
import {prisma} from '@/libs/prisma';
import {checkPermission} from '@/modules/permissions/access-control';
import {readPreReleasePlanInTransaction} from './production-release-service';
import {RELEASE_VIEW} from './production-release-policy';
import {DeskError} from './order-policy';
import {assessNewMaterial,estimateTechnicalLoad,parsePreReleaseQuery,type TechnicalRate} from './pre-release-assessment-policy';
import {APS_VIEW} from '../production/aps-policy';
import {activeCapacity,activeCapacityQuery} from '../production/aps-capacity-policy';
import {PREVENTIVE_ACTION,PREVENTIVE_ENTITY,PREVENTIVE_ID,parsePreventiveRegistry} from '../warehouse/preventive-mrp-config';
import {readPreventiveSnapshot} from '../warehouse/preventive-mrp-reader';
export async function readPreReleaseAssessment(actor:string,params:URLSearchParams,includeSchedule=false){
 return prisma.$transaction(async tx=>{
  const now=new Date(),q=parsePreReleaseQuery(params,now);
  for(const permission of [...RELEASE_VIEW,APS_VIEW]){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||g.isSystemAdmin||!g.scopes.includes('ALL'))throw new DeskError('مجوز سراسری بررسی تولید، APS، کالا و موجودی لازم است.',403);}
  const p=await readPreReleasePlanInTransaction(tx,actor,q,now);
  if(p.kind==='options')return {...p,query:q};
  const setting=await tx.auditLog.findFirst({where:{entityType:PREVENTIVE_ENTITY,entityId:PREVENTIVE_ID,action:PREVENTIVE_ACTION},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{details:true}});
  const profiles=setting?parsePreventiveRegistry(setting.details):[];
  const snapshot=await readPreventiveSnapshot(tx,profiles,now);
  const materials=p.needs.map(n=>{const old=snapshot.forecasts.find(f=>f.profile.itemId===n.itemId&&f.profile.locationId===p.location.id);return assessNewMaterial(n,old?.profile??null,old?.result??null,snapshot.today,p.start);});
  const stepIds=[...new Set(p.orders.flatMap(o=>o.routeSteps.map(s=>s.id)))];
  const [rows,baselines]=await Promise.all([
   tx.productionOperationStandard.findMany({where:{routingStepId:{in:stepIds},status:{in:['ACTIVE','RETIRED']},activatedAt:{lte:now}},take:3001,select:{id:true,machineId:true,routingStepId:true,status:true,outputUnit:true,goodPerHour:true,version:true,activatedAt:true,createdByUserId:true,approvedByUserId:true,machine:{select:{status:true,managedAssignments:true,workCenterCode:true}}}}),
   tx.productionApsBaseline.findMany(activeCapacityQuery),
  ]);
  if(rows.length>3000)throw new DeskError('سقف بررسی نرخ استاندارد تکمیل شده است.');
  const rates:TechnicalRate[]=rows.map(r=>({id:r.id,machineId:r.machineId,stepId:r.routingStepId,status:r.status,unit:r.outputUnit,rate:r.goodPerHour.toString(),version:r.version,activated:r.activatedAt,creator:r.createdByUserId,approver:r.approvedByUserId,machineActive:r.machine.status==='ACTIVE',managed:r.machine.managedAssignments,workCenterCode:r.machine.workCenterCode}));
  const capacity=activeCapacity(baselines);
  const load=p.orders.map(o=>({sku:o.sku,name:o.name,quantity:o.quantity,steps:estimateTechnicalLoad(o.routeSteps.map(s=>({...s,name:s.operationName})),p.plans.find(k=>k.workOrderId===o.lineId)!.kits.map(k=>k.targetFinishedPieces),rates,now)}));
  const machines=new Set(load.flatMap(o=>o.steps.flatMap(s=>s.candidateMachines)));
  const end=Date.parse(p.requested+'T23:59:59.999+03:30');
  // Existing committed machine minutes are context, not an available capacity estimate.
  const committedMinutes=capacity.intervals.filter(op=>machines.has(op.machineId)).reduce((n,op)=>n+Math.max(0,Math.min(end,Date.parse(op.end))-Math.max(+now,Date.parse(op.start)))/60000,0);
  const readyDay=materials.length&&materials.every(m=>m.readyDay!==null)?materials.reduce((latest,m)=>m.readyDay!>latest?m.readyDay!:latest,snapshot.today):null;
  const schedule=includeSchedule?await (await import('./pre-release-schedule-reader')).readPreReleaseSchedule(tx,p,readyDay,rates,baselines,capacity,now):null;
  return {schedule,kind:'assessment' as const,query:q,requested:p.requested,location:p.location,kitCount:p.kitCount,warnings:p.warnings,materials,load,committedMinutes:Math.ceil(committedMinutes),readyDay,asOf:now.toISOString()};
 },{isolationLevel:'RepeatableRead',timeout:45000});
}
