/** Read-only whole-work-order coverage. A capacity scenario is never a delivery promise. */
import { ApsError, type planKits } from './aps-policy.ts';
import { planWorkOrderKits, type KitMaterial } from './material-kit-plan.ts';

export type ApsOrderInput = {
  id:string; orderNumber:string; product:string; productUnit:string; productActive:boolean;
  status:string; plannedQuantity:string; bomStatus:string; bomValid:boolean;
  materials:KitMaterial[]; legacyRuns:number;
  kits:{id:string;sequence:number;target:number;status:string}[];
};
type ScenarioKit=ReturnType<typeof planKits>['kits'][number];

export function summarizeApsOrders(orders:readonly ApsOrderInput[],scenario:readonly ScenarioKit[],verified?:ReadonlySet<string>){
  if(orders.length>200||scenario.length>200||orders.reduce((n,o)=>n+o.kits.length,0)>200||new Set(orders.map(o=>o.id)).size!==orders.length||new Set(scenario.map(k=>k.id)).size!==scenario.length)throw new ApsError('شواهد دستورهای تولید تکراری یا بیش از سقف است.');
  const byId=new Map(scenario.map(k=>[k.id,k]));
  const seen=new Set<string>();
  const result=orders.map(o=>{
    const reasons=new Set<string>();
    const counts={waiting:0,prepared:0,issued:0,accepted:0,missing:0,scheduled:0};
    const base={id:o.id,orderNumber:o.orderNumber,product:o.product,status:o.status,plannedQuantity:o.plannedQuantity};
    if(o.kits.length>100)throw new ApsError('تعداد کیت‌های یک دستور بیش از سقف بررسی است.');
    for(const k of o.kits){if(seen.has(k.id))throw new ApsError('شناسه کیت بین دستورها تکراری است.');seen.add(k.id);}
    let plan:ReturnType<typeof planWorkOrderKits>|null=null;
    try{
      if(!o.productActive||o.productUnit!=='PIECE'||!o.bomValid)throw new Error('invalid reference');
      // Only calculate the expected pack identities; does not release a PLANNED/PAUSED order.
      plan=planWorkOrderKits({workOrderId:o.id,orderNumber:o.orderNumber,status:'RELEASED',plannedQuantity:o.plannedQuantity,bomStatus:o.bomStatus,materials:o.materials});
    }catch{reasons.add('INVALID_KIT_PLAN');}
    if(!['RELEASED','IN_PROGRESS'].includes(o.status))reasons.add('ORDER_NOT_RELEASED');
    if(o.legacyRuns!==0)reasons.add('LEGACY_RUN');
    const bySequence=new Map<number,ApsOrderInput['kits'][number]>();
    for(const k of o.kits){
      if(bySequence.has(k.sequence)||!plan?.kits.some(p=>p.sequence===k.sequence&&p.targetFinishedPieces===k.target))reasons.add('KIT_PLAN_MISMATCH');
      bySequence.set(k.sequence,k);
      switch(k.status){
        case 'WAITING_MATERIALS':counts.waiting++;reasons.add('WAITING_MATERIALS');break;
        case 'PREPARED':counts.prepared++;if(!verified?.has(k.id))reasons.add(verified===undefined?'AWAITING_HANDOVER':'RESERVATION_UNVERIFIED');break;
        case 'ISSUED':counts.issued++;reasons.add('AWAITING_HANDOVER');break;
        case 'ACCEPTED':counts.accepted++;break;
        default:reasons.add('KIT_PLAN_MISMATCH');
      }
    }
    let finish:number|null=null,first:number|null=null;
    let late=false;
    for(const p of plan?.kits??[]){
      const k=bySequence.get(p.sequence);
      if(!k){counts.missing++;reasons.add('MISSING_KITS');continue;}
      if((k.status!=='ACCEPTED'&&!(k.status==='PREPARED'&&verified?.has(k.id)))||k.target!==p.targetFinishedPieces)continue;
      const s=byId.get(k.id);
      if(!s||s.orderId!==o.id||s.sequence!==k.sequence||s.target!==k.target||s.status!==k.status){reasons.add('NO_SCENARIO');continue;}
      if(s.reason){reasons.add(s.reason);continue;}
      if(!s.finish||!s.operations.length||s.operations.some(op=>op.setupMinutes===null)){reasons.add('UNVERIFIED_DURATION');continue;}
      const end=Date.parse(s.finish),start=Date.parse(s.operations[0].start);
      if(!Number.isFinite(end)||!Number.isFinite(start)||end<=start){reasons.add('NO_SCENARIO');continue;}
      counts.scheduled++;finish=finish===null?end:Math.max(finish,end);first=first===null?start:Math.min(first,start);late=late||s.late===true;
    }
    const complete=!!plan&&reasons.size===0&&counts.scheduled===plan.kits.length&&finish!==null&&first!==null;
    return {...base,expectedKits:plan?.kits.length??null,counts,reasons:[...reasons],state:complete?(counts.prepared>0?'CONDITIONAL_SCENARIO' as const:'COMPLETE_SCENARIO' as const):'BLOCKED' as const,first:complete&&first!==null?new Date(first).toISOString():null,finish:complete&&finish!==null?new Date(finish).toISOString():null,late:complete?late:null};
  });
  if(scenario.some(k=>!seen.has(k.id)))throw new ApsError('کیت سناریو در فهرست کامل دستورها یافت نشد.');
  return result;
}
