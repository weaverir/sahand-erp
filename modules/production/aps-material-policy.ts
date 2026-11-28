/** A PREPARED kit is a conditional scenario candidate, never a physical handover. */
import { getIssuableKit, KIT_ISSUE_UNIT_SET, KIT_MEASURED_UNIT_SET, KIT_REFERENCE_TYPE } from '../warehouse/material-kit-policy.ts';
import { parseStockDecimal } from '../warehouse/stock-availability-policy.ts';
import { verifiedMeasurementRemaining } from '../warehouse/stock-measurement-policy.ts';
import type { ApsOrderInput } from './aps-order-policy.ts';
import { ApsError } from './aps-policy.ts';

type DecimalValue={toString():string};
type Hold={id:string;itemId:string;batchId:string|null;locationId:string;referenceType:string;referenceId:string;isActive:boolean;quantity:DecimalValue};
type Balance={itemId:string;locationId:string;batchId:string|null;quantity:DecimalValue;batch:{itemId:string;qualityStatus:string}|null;measurements:{status:string;verifiedRemaining:DecimalValue|null;unverifiedBookQuantity:DecimalValue|null}[]};
export type PreparedEvidence={id:string;workOrderId:string;sequence:number;targetFinishedPieces:number;status:string;sourceLocationId:string;issuedAt:Date|null;issuedByUserId:string|null;acceptedAt:Date|null;sourceLocation:{isActive:boolean;warehouse:{isActive:boolean}};lines:{id:string;lineNumber:number;itemId:string;batchId:string;reservationId:string;quantity:DecimalValue}[]};
const key=(...parts:string[])=>JSON.stringify(parts);
const scale=BigInt(10000), zero=BigInt(0);
function quantity(v:DecimalValue,unit:string,positive=false){
  const n=parseStockDecimal(v.toString());
  if(!KIT_ISSUE_UNIT_SET.has(unit)||positive&&n===zero||!KIT_MEASURED_UNIT_SET.has(unit)&&n%scale!==zero)throw new Error('Invalid material quantity');
  return n;
}
/** Only IDs proven by current exact stock evidence may enter the capacity scenario. */
export function verifyPreparedMaterials(orders:readonly ApsOrderInput[],kits:readonly PreparedEvidence[],balances:readonly Balance[],holds:readonly Hold[],movementKitIds:readonly string[]){
  if(orders.length>200||kits.length>200||kits.reduce((n,k)=>n+k.lines.length,0)>2000||balances.length>5000||holds.length>5000||movementKitIds.length>5000)throw new ApsError('شواهد رزرو بیش از سقف بررسی است.');
  if(new Set(kits.map(k=>k.id)).size!==kits.length||new Set(orders.map(o=>o.id)).size!==orders.length||new Set(holds.map(h=>h.id)).size!==holds.length)throw new ApsError('شواهد رزرو تکراری است.');
  const verified=new Set<string>();
  const orderById=new Map(orders.map(o=>[o.id,o]));
  const holdById=new Map(holds.map(h=>[h.id,h]));
  const moved=new Set(movementKitIds);
  for(const kit of kits){
    try {
      const order=orderById.get(kit.workOrderId);
      if(!order||!order.productActive||order.productUnit!=='PIECE'||!order.bomValid||order.legacyRuns!==0||kit.status!=='PREPARED'||kit.issuedAt||kit.issuedByUserId||kit.acceptedAt||moved.has(kit.id)||!kit.sourceLocation.isActive||!kit.sourceLocation.warehouse.isActive||!kit.lines.length||kit.lines.length>100)continue;
      const matching=order.kits.filter(k=>k.sequence===kit.sequence);
      if(matching.length!==1||matching[0].id!==kit.id||matching[0].status!==kit.status||matching[0].target!==kit.targetFinishedPieces)continue;
      const expected=getIssuableKit({workOrderId:order.id,orderNumber:order.orderNumber,status:order.status,plannedQuantity:order.plannedQuantity,bomStatus:order.bomStatus,materials:order.materials},kit.sequence);
      if(expected.targetFinishedPieces!==kit.targetFinishedPieces)continue;
      const requirements=new Map(expected.materials.map(m=>[m.itemId,m]));
      const ownIds=new Set<string>(),lineIds=new Set<string>(),own=new Map<string,bigint>();
      let ok=true;
      for(const [i,l] of kit.lines.entries()){
        const material=requirements.get(l.itemId),h=holdById.get(l.reservationId);
        if(!material||!h||!h.isActive||!l.id||!l.batchId||l.lineNumber!==i+1||lineIds.has(l.id)||ownIds.has(h.id)||h.referenceType!==KIT_REFERENCE_TYPE||h.referenceId!==kit.id||h.itemId!==l.itemId||h.batchId!==l.batchId||h.locationId!==kit.sourceLocationId){ok=false;break;}
        const q=quantity(l.quantity,material.unit,true);
        if(quantity(h.quantity,material.unit,true)!==q){ok=false;break;}
        ownIds.add(h.id);lineIds.add(l.id);own.set(l.itemId,(own.get(l.itemId)??zero)+q);
      }
      if(!ok||holds.some(h=>h.isActive&&h.referenceType===KIT_REFERENCE_TYPE&&h.referenceId===kit.id&&!ownIds.has(h.id)))continue;
      for(const material of expected.materials){
        if((own.get(material.itemId)??zero)!==quantity(material.required,material.unit,true)){ok=false;break;}
        const relevant=holds.filter(h=>h.isActive&&h.itemId===material.itemId&&h.locationId===kit.sourceLocationId);
        const total=new Map<string,bigint>();
        for(const h of relevant){if(!h.batchId)throw new Error('Unbatched hold');total.set(h.batchId,(total.get(h.batchId)??zero)+quantity(h.quantity,material.unit,true));}
        const byBatch=new Map<string,bigint>();
        for(const b of balances.filter(b=>b.itemId===material.itemId&&b.locationId===kit.sourceLocationId)){
          if(!b.batchId||!b.batch||b.batch.itemId!==b.itemId||b.batch.qualityStatus!=='APPROVED')continue;
          if(byBatch.has(b.batchId)||b.measurements.length>1)throw new Error('Ambiguous stock');
          const book=quantity(b.quantity,material.unit);
          const c=b.measurements[0];
          const certified=KIT_MEASURED_UNIT_SET.has(material.unit)?verifiedMeasurementRemaining(b.quantity.toString(),c?{status:c.status,verifiedRemaining:c.verifiedRemaining?.toString()??null,unverifiedBookQuantity:c.unverifiedBookQuantity?.toString()??null}:null):null;
          byBatch.set(b.batchId,KIT_MEASURED_UNIT_SET.has(material.unit)?(certified===null?zero:quantity(certified,material.unit)):book);
        }
        // Every active commitment is counted, including sales and other production orders.
        for(const [batchId,q] of total){if(q>(byBatch.get(batchId)??zero)){ok=false;break;}}
        if(!ok)break;
      }
      if(ok)verified.add(kit.id);
    }catch{ /* Malformed evidence is not proof of readiness. */ }
  }
  return verified;
}
