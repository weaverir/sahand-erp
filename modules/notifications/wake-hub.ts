import 'server-only';
import { collectNotificationOutbox } from './outbox';

export const OUTBOX_INTERVAL = 2000;
// One collector per server process, and none while there are no subscribers.
// The DB transaction lock serializes collectors across separate processes.
// Only a wake-up signal is published, never a source ID, user ID or payload.
export function createWakeHub(collect:()=>Promise<bigint>,interval=OUTBOX_INTERVAL){
  const subscribers=new Set<()=>void>();
  let timer:ReturnType<typeof setTimeout>|undefined;
  let running=false;
  let last:bigint|undefined;
  let failures=0;
  function schedule(delay:number){
    if(!subscribers.size||running||timer!==undefined)return;
    timer=setTimeout(()=>{timer=undefined;void tick();},delay);
  }
  async function tick(){
    if(running||!subscribers.size)return;
    running=true;
    try{
      const next=await collect();
      if(next!==last){last=next;for(const notify of [...subscribers]){try{notify();}catch{/* isolate subscribers */}}}
      failures=0;
    }catch{
      // The periodic authorized snapshot still works without the collector.
      failures=Math.min(failures+1,4);
    }finally{
      running=false;
      if(!subscribers.size)last=undefined;
      schedule(Math.min(interval*2**failures,30000));
    }
  }
  return {subscribe(notify:()=>void){
    subscribers.add(notify);schedule(0);
    let closed=false;
    return ()=>{
      if(closed)return;closed=true;subscribers.delete(notify);
      if(!subscribers.size){if(timer!==undefined)clearTimeout(timer);timer=undefined;last=undefined;failures=0;}
    };
  }};
}
const shared=globalThis as typeof globalThis & {sahandNotificationWakeV1?:ReturnType<typeof createWakeHub>};
export function subscribeNotificationWake(notify:()=>void){
  const hub=shared.sahandNotificationWakeV1??=createWakeHub(collectNotificationOutbox);
  const stopFallback=hub.subscribe(notify);
  let closed=false;
  let stopPostgres:()=>void=()=>{};
  // LISTEN is an optional acceleration. The existing collector and authorized
  // periodic snapshot keep working if the listener is unavailable.
  void import('./postgres-wake').then(({subscribePostgresWake})=>{
    if(!closed)stopPostgres=subscribePostgresWake(notify);
  }).catch(()=>{});
  return ()=>{if(closed)return;closed=true;stopFallback();stopPostgres();};
}
