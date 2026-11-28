import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { identifier, KIT_QR_PATTERN, plainObject, parseQuantity, type Unit } from "./execution-policy";
import { ProductionQcError, parsePlan, parseInspection, assertQualityRelease } from "./quality-inspection-policy";

const VIEW = "production.work_order.view";
const PLAN = "production.quality.plan.approve";
const INSPECT = "production.quality.approve";
function fail(message: string, status = 409): never { throw new ProductionQcError(message, status); }
function validated<T>(fn: () => T): T { try { return fn(); } catch (e) { if (e instanceof ProductionQcError) throw e; return fail(e instanceof Error ? e.message : "درخواست نامعتبر است.",400); } }
async function permission(tx: Prisma.TransactionClient, actor: string, key: string) {
  const p = await checkPermission({ userId: actor, permission: key }, tx);
  if (!p.allowed || !p.scopes.includes("ALL")) fail("مجوز سراسری این عملیات لازم است.",403);
}
async function transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt=0; attempt<3; attempt++) {
    try { return await prisma.$transaction(work,{isolationLevel:"Serializable",timeout:20000}); }
    catch(e) { const code = e && typeof e === "object" && "code" in e ? e.code : null;
      if (code === "P2034" && attempt<2) continue;
      if (code === "P2034" || code === "P2002") fail("ثبت هم‌زمان؛ ابتدا اطلاعات را دوباره دریافت کنید.");
      throw e;
    }
  }
  return fail("ثبت کنترل کیفیت ممکن نشد.");
}
const planSelect = { routingStepId:true, required:true, method:true, minimumSample:true, criteria:true, inspectionStation:true } as const;
const evidenceSelect = { id:true, revision:true, inspectorUserId:true, method:true, proposedGood:true, proposedRejected:true, inspected:true, passed:true, rework:true, scrap:true, released:true, notes:true, createdAt:true } as const;
type Evidence = Prisma.ProductionQualityInspectionGetPayload<{select:typeof evidenceSelect}>;
function dto(e: Evidence) { return {...e, proposedGood:e.proposedGood.toString(), proposedRejected:e.proposedRejected.toString(), inspected:e.inspected.toString(), passed:e.passed.toString(), rework:e.rework.toString(), scrap:e.scrap.toString(), createdAt:e.createdAt.toISOString()}; }
export async function getQualityPlans(actor: string) {
  return transaction(async tx => {
    await permission(tx,actor,VIEW); await permission(tx,actor,PLAN);
    const steps=await tx.routingStep.findMany({where:{outputUnit:{not:null},routingVersion:{status:{in:["DRAFT","APPROVED"]}}},take:200,orderBy:[{routingVersionId:"desc"},{sequence:"asc"}],select:{id:true,operationName:true,sequence:true,outputUnit:true,requiresQC:true,independentQcRequired:true,qualityPlan:{select:planSelect},_count:{select:{stationHandoffs:true}},routingVersion:{select:{versionNumber:true,status:true,productProfile:{select:{item:{select:{sku:true,name:true}}}}}}}});
    return steps.map(s=>({...s,qualityPlan:s.qualityPlan?{...s.qualityPlan,minimumSample:s.qualityPlan.minimumSample?.toString()??null}:null}));
  });
}
export async function createQualityPlan(raw: unknown, actor: string) {
  const id=validated(()=>identifier(plainObject(raw,["routingStepId","required","method","minimumSample","criteria","inspectionStation"]).routingStepId));
  return transaction(async tx => {
    await permission(tx,actor,VIEW); await permission(tx,actor,PLAN);
    const step=await tx.routingStep.findUnique({where:{id},select:{outputUnit:true,requiresQC:true,independentQcRequired:true,qualityPlan:{select:{routingStepId:true}},_count:{select:{stationHandoffs:true}},routingVersion:{select:{status:true}}}});
    if(!step||!step.outputUnit||!['DRAFT','APPROVED'].includes(step.routingVersion.status)) fail("مرحله نسخه معتبر و دارای واحد خروجی لازم است.");
    if(step.qualityPlan||step._count.stationHandoffs>0) fail("طرح ثابت است؛ برای مرحله استفاده‌شده یا دارای طرح، نسخه جدید مسیر لازم است.");
    const input=validated(()=>parsePlan(raw,step.outputUnit as Unit));
    if((step.requiresQC||step.independentQcRequired)&&!input.required) fail("کنترل کیفیت اجباری مسیر نمی‌تواند اختیاری شود.",400);
    const plan=await tx.productionQualityPlan.create({data:{...input,createdByUserId:actor},select:{routingStepId:true}});
    await tx.auditLog.create({data:{actorUserId:actor,action:"PRODUCTION_QC_PLAN_CREATED",entityType:"ProductionQualityPlan",entityId:id,details:input}});
    return plan;
  });
}
const handoffSelect={id:true,status:true,routingStepId:true,goodQuantity:true,rejectedQuantity:true,outputUnit:true,acceptedByUserId:true,submittedByUserId:true,offeredByUserId:true,
  routingStep:{select:{operationName:true,routingVersionId:true,qualityPlan:{select:planSelect}}},
  assignment:{select:{operatorUserId:true,session:{select:{supervisorUserId:true}}}},kit:{select:{qrCode:true,status:true,workOrder:{select:{orderNumber:true,status:true,routingVersionId:true}}}}} as const;
type Handoff=Prisma.ProductionStationHandoffGetPayload<{select:typeof handoffSelect}>;
function eligible(h: Handoff, actor: string) {
  if(h.status!=="SUBMITTED"||h.kit.status!=="ACCEPTED"||!["RELEASED","IN_PROGRESS"].includes(h.kit.workOrder.status)||h.routingStep.routingVersionId!==h.kit.workOrder.routingVersionId||!h.routingStep.qualityPlan||!h.goodQuantity||h.goodQuantity.lte(0)||!h.submittedByUserId||h.submittedByUserId!==h.acceptedByUserId) fail("مرحله در انتظار بازرسی معتبر نیست.");
  if([h.acceptedByUserId,h.submittedByUserId,h.offeredByUserId,h.assignment.operatorUserId,h.assignment.session.supervisorUserId].includes(actor)) fail("بازرس باید از اپراتور، تحویل‌دهنده و مسئول شیفت مستقل باشد.",403);
}
export async function scanQuality(qrCode: string, actor: string) {
  if(!KIT_QR_PATTERN.test(qrCode)) fail("QR اصلی پک معتبر نیست.",400);
  return transaction(async tx => {
    await permission(tx,actor,VIEW); await permission(tx,actor,INSPECT);
    const h=await tx.productionStationHandoff.findFirst({where:{kit:{qrCode}},orderBy:{sequence:"desc"},select:handoffSelect});
    if(!h) fail("پک پیدا نشد.",404);
    eligible(h,actor);
    const plan=h.routingStep.qualityPlan!;
    const history=await tx.productionQualityInspection.findMany({where:{handoffId:h.id},orderBy:{revision:"desc"},take:30,select:evidenceSelect});
    return {handoffId:h.id,qrCode,orderNumber:h.kit.workOrder.orderNumber,operationName:h.routingStep.operationName,unit:h.outputUnit,originalGood:h.goodQuantity!.toString(),originalRejected:h.rejectedQuantity?.toString()??"0",plan:{...plan,minimumSample:plan.minimumSample?.toString()??null},history:history.map(dto)};
  });
}
// Read-only history remains available after output verification or movement to the next station.
export async function getQualityHistory(qrCode: string, actor: string) {
  if(!KIT_QR_PATTERN.test(qrCode)) fail("QR اصلی پک معتبر نیست.",400);
  return transaction(async tx=>{
    await permission(tx,actor,VIEW); await permission(tx,actor,INSPECT);
    const rows=await tx.productionQualityInspection.findMany({
      where:{handoff:{kit:{qrCode}}}, orderBy:[{createdAt:"desc"},{id:"desc"}], take:120,
      select:{...evidenceSelect, inspector:{select:{fullName:true}}, handoff:{select:{
        sequence:true, outputUnit:true, routingStep:{select:{operationName:true}},
        kit:{select:{workOrder:{select:{orderNumber:true}}}},
      }}},
    });
    return rows.map(r=>({...dto(r),inspectorName:r.inspector.fullName,sequence:r.handoff.sequence,operationName:r.handoff.routingStep.operationName,unit:r.handoff.outputUnit,orderNumber:r.handoff.kit.workOrder.orderNumber}));
  });
}
export async function recordQuality(raw: unknown, actor: string) {
  const v=validated(()=>plainObject(raw,["handoffId","qrCode","expectedRevision","proposedGood","proposedRejected","inspected","passed","rework","scrap","notes"]));
  const id=validated(()=>identifier(v.handoffId));
  return transaction(async tx=>{
    await permission(tx,actor,VIEW); await permission(tx,actor,INSPECT);
    const h=await tx.productionStationHandoff.findUnique({where:{id},select:handoffSelect});
    if(!h||h.kit.qrCode!==v.qrCode) fail("QR متعلق به این مرحله نیست.",404);
    eligible(h,actor);
    const latestHandoff=await tx.productionStationHandoff.findFirst({where:{kit:{qrCode:h.kit.qrCode}},orderBy:{sequence:"desc"},select:{id:true}});
    if(latestHandoff?.id!==id) fail("این مرحله دیگر مرحله جاری پک نیست.");
    const latest=await tx.productionQualityInspection.findFirst({where:{handoffId:id},orderBy:{revision:"desc"},select:evidenceSelect});
    if(latest?.released) fail("بازرسی قبول‌شده ثابت است؛ برای تأیید مقدار به مسئول شیفت مراجعه کنید.");
    if(v.expectedRevision!==(latest?.revision??0)) fail("نسخه بازرسی تغییر کرده است؛ QR را دوباره استعلام کنید.");
    const plan=h.routingStep.qualityPlan!;
    const input=validated(()=>parseInspection(raw,{unit:h.outputUnit,originalGood:h.goodQuantity!.toString(),originalRejected:h.rejectedQuantity?.toString()??"0",method:plan.method,minimumSample:plan.minimumSample?.toString()??null,previousHold:!!latest}));
    if(latest && parseQuantity(input.proposedGood,h.outputUnit)>parseQuantity(latest.proposedGood.toString(),h.outputUnit)-parseQuantity(latest.scrap.toString(),h.outputUnit,false)) fail("اسقاط قطعی بازرسی قبلی نباید به موجودی سالم بازگردد.");
    const evidence=await tx.productionQualityInspection.create({data:{handoffId:id,planStepId:h.routingStepId,inspectorUserId:actor,revision:input.expectedRevision+1,method:input.method,proposedGood:input.proposedGood,proposedRejected:input.proposedRejected,inspected:input.inspected,passed:input.passed,rework:input.rework,scrap:input.scrap,released:input.released,notes:input.notes},select:evidenceSelect});
    await tx.auditLog.create({data:{actorUserId:actor,action:input.released?"PRODUCTION_QC_RELEASED":"PRODUCTION_QC_HELD",entityType:"ProductionQualityInspection",entityId:evidence.id,details:{handoffId:id,revision:evidence.revision,method:input.method,proposedGood:input.proposedGood,proposedRejected:input.proposedRejected,inspected:input.inspected,passed:input.passed,rework:input.rework,scrap:input.scrap,notes:input.notes}}});
    return dto(evidence);
  });
}
// Called inside the existing serializable output-verification transaction, before any VERIFIED write.
export async function requireQualityRelease(tx: Prisma.TransactionClient, handoffId: string, review:{goodQuantity:string;rejectedQuantity:string},actor:string) {
  const h=await tx.productionStationHandoff.findUnique({where:{id:handoffId},select:{outputUnit:true,routingStep:{select:{independentQcRequired:true,qualityPlan:{select:{required:true}}}}}});
  if(!h) fail("مرحله یافت نشد.",404);
  const {qualityPlan,independentQcRequired}=h.routingStep;
  if(!qualityPlan){if(independentQcRequired) fail("طرح کنترل کیفیت اجباری تعریف نشده است.");return;}
  const latest=await tx.productionQualityInspection.findFirst({where:{handoffId},orderBy:{revision:"desc"},select:{released:true,inspectorUserId:true,proposedGood:true,proposedRejected:true}});
  assertQualityRelease(qualityPlan.required||independentQcRequired,latest?{...latest,proposedGood:latest.proposedGood.toString(),proposedRejected:latest.proposedRejected.toString()}:null,review,actor,h.outputUnit);
}
