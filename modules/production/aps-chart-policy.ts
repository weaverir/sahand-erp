export type ChartKit={id:string;orderId:string;orderNumber:string;target:number;reason:string|null;late:boolean|null};
export type ChartOperation={kitId:string;machineId:string;machine:string;start:string;end:string;minutes:number;step:string};
export function summarizeApsCharts(kits:readonly ChartKit[],operations:readonly ChartOperation[]){
  const machine=new Map<string,{id:string;name:string;minutes:number}>(),orders=new Map<string,{id:string;name:string;planned:number;unplanned:number}>();
  const counts={onTime:0,late:0,noDue:0,unplanned:0,excluded:0};
  const kitMap=new Map(kits.map(k=>[k.id,k]));
  for(const k of kits){
    if(k.reason==='WIP'||k.reason==='RECEIVED'||k.reason==='APPROVED_BASELINE'){counts.excluded++;continue;}
    const row=orders.get(k.orderId)??{id:k.orderId,name:k.orderNumber,planned:0,unplanned:0};
    if(k.reason){counts.unplanned++;row.unplanned+=k.target;}else{if(k.late===true)counts.late++;else if(k.late===false)counts.onTime++;else counts.noDue++;row.planned+=k.target;}
    orders.set(k.orderId,row);
  }
  const bars=operations.filter(o=>kitMap.has(o.kitId)&&Number.isFinite(Date.parse(o.start))&&Date.parse(o.end)>Date.parse(o.start)).map(o=>({...o,orderNumber:kitMap.get(o.kitId)!.orderNumber}));
  for(const o of bars){const row=machine.get(o.machineId)??{id:o.machineId,name:o.machine,minutes:0};row.minutes+=(Date.parse(o.end)-Date.parse(o.start))/60000;machine.set(o.machineId,row);}
  return {counts,machines:[...machine.values()].sort((a,b)=>b.minutes-a.minutes||a.id.localeCompare(b.id)),orders:[...orders.values()],bars};
}
