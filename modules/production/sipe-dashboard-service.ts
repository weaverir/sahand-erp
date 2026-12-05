import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/libs/prisma';
import { checkPermission } from '@/modules/permissions/access-control';
import { ApsError, APS_VIEW } from './aps-policy';
import { readApsDeviationInTransaction } from './aps-deviation-service';
import { readPreventiveOverviewInTransaction } from '@/modules/warehouse/preventive-mrp-service';
import { summarizeSipeDeviation, summarizeSipeSupply } from './sipe-dashboard-policy';

const BASE='production.work_order.view';
const APS=[BASE,APS_VIEW];
const SUPPLY=[BASE,'warehouse.stock.view','items.items.view'];
const SALES=[BASE,'sales.sales_order.view'];
const INCOMING=[BASE,'production.sales_review.view'];
async function permitted(tx:Prisma.TransactionClient,actor:string,keys:readonly string[]){
 for(const permission of keys){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||g.isSystemAdmin||!g.scopes.includes('ALL'))return false;}
 return true;
}
type Panel<T>={state:'READY';asOf:string;data:T}|{state:'DENIED'|'UNAVAILABLE'};
async function panel<T>(actor:string,keys:readonly string[],read:(tx:Prisma.TransactionClient,now:Date)=>Promise<T>):Promise<Panel<T>>{
 try{return await prisma.$transaction(async tx=>{
   if(!await permitted(tx,actor,keys))return {state:'DENIED'} as const;
   const now=new Date();return {state:'READY',asOf:now.toISOString(),data:await read(tx,now)} as const;
 },{isolationLevel:'RepeatableRead',timeout:30000});}catch{return {state:'UNAVAILABLE'};}
}
export async function readSipeDashboard(actor:string){
 // Each section has its own bounded read snapshot; failure in one source cannot mask another.
 const access=await prisma.$transaction(async tx=>{
   if(!await permitted(tx,actor,[BASE]))throw new ApsError('مجوز سراسری مشاهده تولید لازم است.',403);
   return {aps:await permitted(tx,actor,APS),supply:await permitted(tx,actor,SUPPLY),sales:await permitted(tx,actor,SALES),incoming:await permitted(tx,actor,INCOMING)};
 },{isolationLevel:'RepeatableRead',timeout:10000});
 const [production,deviation,supply,sales,incoming]=await Promise.all([
   panel(actor,[BASE],async tx=>{
     const [planned,released,inProgress,paused]=await Promise.all([
       tx.workOrder.count({where:{status:'PLANNED'}}),tx.workOrder.count({where:{status:'RELEASED'}}),tx.workOrder.count({where:{status:'IN_PROGRESS'}}),tx.workOrder.count({where:{status:'PAUSED'}}),
     ]);return {planned,released,inProgress,paused};
   }),
   panel(actor,APS,async(tx,now)=>summarizeSipeDeviation(await readApsDeviationInTransaction(tx,actor,now))),
   panel(actor,SUPPLY,async(tx,now)=>summarizeSipeSupply(await readPreventiveOverviewInTransaction(tx,actor,now))),
   panel(actor,SALES,async tx=>{
     const [waiting,inProduction,dispatched]=await Promise.all([
       tx.salesProductionReview.count({where:{stage:'SALES_PENDING',salesOrder:{status:'DRAFT'}}}),
       tx.salesOrder.count({where:{status:'IN_PRODUCTION'}}),tx.salesOrder.count({where:{status:'DISPATCHED'}}),
     ]);return {waiting,inProduction,dispatched};
   }),
   panel(actor,INCOMING,async tx=>{
     const [waiting,proposed]=await Promise.all([
       tx.salesProductionReview.count({where:{stage:'PRODUCTION_PENDING',salesOrder:{status:'CONFIRMED'},release:{is:null}}}),
       tx.salesProductionReview.count({where:{stage:'SCHEDULE_PROPOSED',salesOrder:{status:'CONFIRMED'},release:{is:null}}}),
     ]);return {waiting,proposed};
   }),
 ]);
 return {access,production,deviation,supply,sales,incoming};
}
