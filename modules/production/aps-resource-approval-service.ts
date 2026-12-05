import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { prisma } from '@/libs/prisma';
import { checkPermission } from '@/modules/permissions/access-control';
import { ApsError, APS_VIEW } from './aps-policy';
import { readApsInTransaction } from './aps-service';
import { AssignmentPlanningError, registerReviewedApsResource } from './assignment-planning-service';
import { parseResourceApproval, resourceReviewPayload, usedResourceRows, type ResourceReview, type ResourceSettings } from './aps-resource-approval-policy';
export function resourceReviewToken(review:ResourceReview,settings:ResourceSettings){return createHash('sha256').update(JSON.stringify(resourceReviewPayload(review,settings))).digest('hex');}
export async function approveApsResources(actor:string,raw:unknown){
  const command=parseResourceApproval(raw);
  try{return await prisma.$transaction(async tx=>{
    const permissions=['production.work_order.view','production.work_order.create',APS_VIEW,...(command.settings.scope==='reserved'?['warehouse.stock.view','items.items.view']:[])];
    for(const permission of permissions){const grant=await checkPermission({userId:actor,permission},tx);if(!grant.allowed||!grant.scopes.includes('ALL'))throw new ApsError('مجوز سراسری ثبت منابع تولید لازم است.',403);}
    const data=await readApsInTransaction(tx,actor,command.query,undefined,undefined,true);
    const review=data.resources;
    if(!review||resourceReviewToken(review,command.settings)!==command.token)throw new ApsError('پیشنهاد تغییر کرده است؛ دوباره محاسبه و بررسی کنید.',409);
    const rows=usedResourceRows(review),batchId=randomUUID();
    const records:{id:string;sessionId:string;stepId:string}[]=[];
    for(const row of rows){const result=await registerReviewedApsResource(tx,actor,row,batchId,command.note);records.push({id:result.id,sessionId:row.sessionId,stepId:row.stepId});}
    return {batchId,records,action:'REGISTER_RESOURCES' as const};
  },{isolationLevel:'Serializable',timeout:45000});}catch(e){if(e instanceof AssignmentPlanningError)throw new ApsError(e.message,e.statusCode);if(e&&typeof e==='object'&&'code' in e&&(e.code==='P2034'||e.code==='P2002'))throw new ApsError('تداخل ثبت هم‌زمان؛ پیشنهادها را دوباره بررسی کنید.',409);throw e;}
}
