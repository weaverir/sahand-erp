// Display-only helpers. Do not use for authorization or posting.
import { matchesResourceSearch } from "../production/resource-workspace-view";
export type ReceiptFilter = "ALL" | "DRAFT" | "POSTED" | "CANCELLED";
type ReceiptSummary = {status:string;receiptNumber:string;supplier:{code:string;name:string};lines:readonly {item:{sku:string;name:string};batch:{batchNumber:string}|null}[]};
export function filterReceipts<T extends ReceiptSummary>(rows:readonly T[], status:ReceiptFilter, query:string):T[] {
 return rows.filter(r=>(status==="ALL"||r.status===status)&&matchesResourceSearch(query,r.receiptNumber,r.supplier.code,r.supplier.name,...r.lines.flatMap(l=>[l.item.sku,l.item.name,l.batch?.batchNumber??""])));
}
export function packingStage(status:string,physical:boolean,materials:boolean):number|null {
 if(status==="DISPATCHED") return physical&&materials?4:null;
 if(status!=="DRAFT"||(materials&&!physical)) return null;
 return materials?3:physical?2:1;
}
