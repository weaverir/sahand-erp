import { parseStockDecimal, formatStockDecimal } from "../warehouse/stock-availability-policy.ts";
import { initialSupplyRequests } from "../warehouse/production-supply-policy.ts";
import { KIT_REFERENCE_TYPE } from "../warehouse/material-kit-policy.ts";
import { StockProductionRequestError } from "./stock-production-request-policy.ts";
import type { Need } from "./production-release-policy.ts";
const fail=():never=>{throw new StockProductionRequestError("رزرو واقعی کیت با نیاز مواد سازگار نیست.",409);};
type Allocation={kitId:string;itemId:string;batchId:string;quantity:{toString():string};reservation:{id:string;itemId:string;batchId:string|null;locationId:string;referenceType:string;referenceId:string;isActive:boolean;quantity:{toString():string}}};
export function reconcileStockReleaseSupply(needs:Need[],kits:readonly {id:string;status:string}[],lines:Allocation[],locationId:string,start:string){
  const zero=BigInt(0),held=new Map<string,bigint>(),ids=new Set(kits.map(k=>k.id)),reservations=new Set<string>();
  if(ids.size!==kits.length||!kits.length||kits.some(k=>k.status!=="PREPARED"&&k.status!=="WAITING_MATERIALS")||lines.length>2000||new Set(needs.map(n=>n.itemId)).size!==needs.length)return fail();
  const known=new Set(needs.map(n=>n.itemId));
  for(const l of lines){const r=l.reservation,q=parseStockDecimal(l.quantity.toString());if(!ids.has(l.kitId)||!known.has(l.itemId)||!l.batchId||q<=zero||reservations.has(r.id)||!r.isActive||r.itemId!==l.itemId||r.batchId!==l.batchId||r.locationId!==locationId||r.referenceId!==l.kitId||r.referenceType!==KIT_REFERENCE_TYPE||parseStockDecimal(r.quantity.toString())!==q)return fail();reservations.add(r.id);held.set(l.itemId,(held.get(l.itemId)??zero)+q);}
  const evidence=needs.map(n=>{const required=parseStockDecimal(n.required),covered=held.get(n.itemId)??zero;if(required<=zero||covered>required)return fail();return {...n,free:formatStockDecimal(covered),shortage:formatStockDecimal(required-covered)};});
  const requests=initialSupplyRequests(evidence,start);
  if((requests.length>0)!==kits.some(k=>k.status==="WAITING_MATERIALS"))return fail();
  return {needs:evidence,requests};
}
