import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { evaluateMaterialVariance, MaterialVarianceError } from "./material-variance-policy";
import { ID } from "./execution-policy";

const PAGE_SIZE=40;
export function parseVarianceQuery(p: URLSearchParams) {
  if ([...p.keys()].some(k=>!["kitId","order","page"].includes(k)) || [...new Set(p.keys())].some(k=>p.getAll(k).length!==1)) throw new MaterialVarianceError("فیلتر نامعتبر است.",400);
  const kitId=p.get("kitId"), order=p.get("order")?.trim()||"";
  const rawPage=p.get("page")??"1";
  if((kitId!==null&&!ID.test(kitId))||order.length>100||!/^[1-9][0-9]{0,2}$/.test(rawPage))throw new MaterialVarianceError("شناسه، شماره دستور یا صفحه نامعتبر است.",400);
  return {kitId,order,page:Number(rawPage)};
}
async function authorize(tx:Prisma.TransactionClient,actor:string) {
  const grants=await Promise.all(["production.work_order.view","warehouse.stock.view","items.items.view"].map(permission=>checkPermission({userId:actor,permission},tx)));
  if(grants.some(p=>!p.allowed||!p.scopes.includes("ALL")))throw new MaterialVarianceError("مجوز سراسری تولید، انبار و کالا لازم است.",403);
}
const summarySelect={id:true,sequence:true,targetFinishedPieces:true,status:true,issuedAt:true,workOrder:{select:{orderNumber:true,productProfile:{select:{item:{select:{sku:true,name:true}}}}}}} as const;
const detailSelect={...summarySelect,
  workOrder:{select:{orderNumber:true,productProfileId:true,bomVersionId:true,routingVersionId:true,
    productProfile:{select:{item:{select:{sku:true,name:true,baseUnit:true}}}},
    bomVersion:{select:{productProfileId:true,versionNumber:true,status:true,lines:{take:101,select:{componentItemId:true,quantity:true,wastePercentage:true,isOptional:true,componentItem:{select:{baseUnit:true}}}}}},
    routingVersion:{select:{productProfileId:true,versionNumber:true,steps:{take:31,orderBy:{sequence:"asc" as const},select:{id:true,sequence:true,outputUnit:true}}}},
  }},
  lines:{take:101,orderBy:{lineNumber:"asc" as const},select:{id:true,itemId:true,batchId:true,quantity:true,item:{select:{sku:true,name:true,baseUnit:true}},batch:{select:{itemId:true,batchNumber:true}}}},
  stationHandoffs:{take:31,orderBy:{sequence:"asc" as const},select:{id:true,routingStepId:true,sequence:true,status:true,outputUnit:true,goodQuantity:true,rejectedQuantity:true,acceptedByUserId:true,submittedByUserId:true,verifiedByUserId:true,
    routingStep:{select:{operationName:true}},assignment:{select:{operatorUserId:true,operator:{select:{fullName:true}},machine:{select:{name:true,code:true}},session:{select:{supervisorUserId:true}}}},
    materialReports:{take:21,orderBy:{revision:"desc" as const},select:{id:true,revision:true,status:true,reportedByUserId:true,reviewedByUserId:true,reviewedAt:true,lines:{take:101,select:{kitLineId:true,consumedQuantity:true,scrapQuantity:true,observedRemaining:true}}}},
  }},
  materialReturns:{take:101,select:{status:true,requestedByUserId:true,receivedByUserId:true,receivedAt:true,lines:{take:101,select:{kitLineId:true,sourceBatchId:true,receivedBatchId:true,quantity:true}}}},
} as const;
function rejectOversized(n:number){if(n>100)throw new MaterialVarianceError("تعداد سوابق بیش از حد گزارش است؛ هیچ جمع ناقصی نمایش داده نمی‌شود.",422);}
export async function readVariance(actor:string,query:ReturnType<typeof parseVarianceQuery>){
  return prisma.$transaction(async tx=>{
    await authorize(tx,actor);
    const where:Prisma.MaterialIssueKitWhereInput={status:{in:["ISSUED","ACCEPTED"]},...(query.order?{workOrder:{orderNumber:query.order}}:{})};
    const kits=await tx.materialIssueKit.findMany({where,select:summarySelect,orderBy:[{issuedAt:"desc"},{id:"desc"}],skip:(query.page-1)*PAGE_SIZE,take:PAGE_SIZE+1});
    const list=kits.slice(0,PAGE_SIZE).map(k=>({...k,issuedAt:k.issuedAt?.toISOString()??null}));
    if(!query.kitId)return {kits:list,hasNext:kits.length>PAGE_SIZE,detail:null};
    const k=await tx.materialIssueKit.findFirst({where:{...where,id:query.kitId},select:detailSelect});
    if(!k)throw new MaterialVarianceError("پک صادرشده موردنظر یافت نشد.",404);
    rejectOversized(k.lines.length);if(k.stationHandoffs.length>30||k.workOrder.routingVersion.steps.length>30)throw new MaterialVarianceError("مسیر بیش از ۳۰ ایستگاه؛ گزارش ناقص نمایش داده نمی‌شود.",422);rejectOversized(k.workOrder.bomVersion.lines.length);rejectOversized(k.workOrder.routingVersion.steps.length);rejectOversized(k.materialReturns.length);
    for(const s of k.stationHandoffs){if(s.materialReports.length>20)throw new MaterialVarianceError("تعداد نسخه‌های گزارش ایستگاه بیش از ۲۰ است.",422);for(const r of s.materialReports)rejectOversized(r.lines.length);}
    for(const r of k.materialReturns)rejectOversized(r.lines.length);
    const o=k.workOrder;
    const result=(()=>{try{return evaluateMaterialVariance({status:k.status,targetFinishedPieces:k.targetFinishedPieces,productUnit:o.productProfile.item.baseUnit,
      bom:{status:o.bomVersion.status,matchesProduct:o.bomVersion.productProfileId===o.productProfileId,lines:o.bomVersion.lines.map(l=>({itemId:l.componentItemId,unit:l.componentItem.baseUnit,quantity:l.quantity.toString(),wastePercentage:l.wastePercentage.toString(),optional:l.isOptional}))},
      route:{matchesProduct:o.routingVersion.productProfileId===o.productProfileId,steps:o.routingVersion.steps},
      lines:k.lines.map(l=>({id:l.id,itemId:l.itemId,batchId:l.batchId,batchItemId:l.batch.itemId,unit:l.item.baseUnit,quantity:l.quantity.toString()})),
      stages:k.stationHandoffs.map(s=>({id:s.id,routingStepId:s.routingStepId,sequence:s.sequence,status:s.status,outputUnit:s.outputUnit,good:s.goodQuantity?.toString()??null,rejected:s.rejectedQuantity?.toString()??null,acceptedBy:s.acceptedByUserId,submittedBy:s.submittedByUserId,verifiedBy:s.verifiedByUserId,operatorId:s.assignment.operatorUserId,supervisorId:s.assignment.session.supervisorUserId,
        reports:s.materialReports.map(r=>({id:r.id,revision:r.revision,status:r.status,reporter:r.reportedByUserId,reviewer:r.reviewedByUserId,reviewed:!!r.reviewedAt,lines:r.lines.map(l=>({kitLineId:l.kitLineId,consumed:l.consumedQuantity.toString(),scrap:l.scrapQuantity.toString(),observed:l.observedRemaining.toString()}))}))})),
      returns:k.materialReturns.map(r=>({status:r.status,requestedBy:r.requestedByUserId,receivedBy:r.receivedByUserId,received:!!r.receivedAt,lines:r.lines.map(l=>({...l,quantity:l.quantity.toString()}))})),
    });}catch(e){if(e instanceof MaterialVarianceError)throw e;throw new MaterialVarianceError(e instanceof Error?e.message:"شواهد نامعتبر است.");}})();
    const detail={id:k.id,sequence:k.sequence,orderNumber:o.orderNumber,product:o.productProfile.item.name,target:k.targetFinishedPieces,bomVersion:o.bomVersion.versionNumber,routingVersion:o.routingVersion.versionNumber,...result,
      rows:result.rows.map(r=>{const item=k.lines.find(l=>l.itemId===r.itemId)!.item;return {...r,sku:item.sku,name:item.name};}),
      stages:result.stages.map(s=>{const stage=k.stationHandoffs.find(h=>h.id===s.id)!;return {...s,operation:stage.routingStep.operationName,machine:stage.assignment.machine.name,operator:stage.assignment.operator.fullName,details:s.details.map(d=>{const line=k.lines.find(l=>l.id===d.kitLineId)!;return {...d,name:line.item.name,sku:line.item.sku,batch:line.batch.batchNumber};})};}),
    };
    return {kits:list,hasNext:kits.length>PAGE_SIZE,detail};
  },{isolationLevel:"RepeatableRead",timeout:15000});
}
