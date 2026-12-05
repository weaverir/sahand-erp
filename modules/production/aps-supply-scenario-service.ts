import 'server-only';
import {prisma} from '@/libs/prisma';
import {checkPermission} from '@/modules/permissions/access-control';
import {readPreventiveReadinessInTransaction} from '../warehouse/preventive-mrp-service';
import {readApsInTransaction} from './aps-service';
import {ApsError,APS_VIEW,type parseApsQuery} from './aps-policy';
export const SUPPLY_SCENARIO_GRANTS=['production.work_order.view',APS_VIEW,'warehouse.stock.view','items.items.view'] as const;
export async function readApsSupplyScenario(actor:string,query:ReturnType<typeof parseApsQuery>){
 return prisma.$transaction(async tx=>{
   for(const permission of SUPPLY_SCENARIO_GRANTS){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||g.isSystemAdmin||!g.scopes.includes('ALL'))throw new ApsError('مجوز سراسری تولید، برنامه‌ریزی، کالا و موجودی لازم است.',403);}
   const snapshot=await readPreventiveReadinessInTransaction(tx,actor,query.now);
   const data=await readApsInTransaction(tx,actor,{...query,scope:'reserved'},undefined,undefined,false,snapshot);
   if(!data.supplyScenario)throw new ApsError('سناریوی مشروط در دسترس نیست.',409);
   return {asOf:data.asOf,horizon:data.horizon,scenario:data.supplyScenario};
 },{isolationLevel:'RepeatableRead',timeout:45000});
}
