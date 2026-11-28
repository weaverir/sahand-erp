// Independent worker loop. The committed journal is durable; NOTIFY is only a hint.
export const WORKER_INTERVAL = 2000;
export const MAX_WORKER_BACKOFF = 30000;

export function waitForWorker(ms:number,signal:AbortSignal):Promise<void>{
  return new Promise(resolve=>{
    if(signal.aborted){resolve();return;}
    const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();};
    const timer=setTimeout(done,ms);
    signal.addEventListener('abort',done,{once:true});
    if(signal.aborted)done();
  });
}

type WorkerOptions={
  collect:()=>Promise<bigint>;
  publish:()=>Promise<void>;
  signal:AbortSignal;
  wait?:(ms:number,signal:AbortSignal)=>Promise<void>;
  onFailure?:(failures:number)=>void;
  onRecovery?:()=>void;
};
export async function runNotificationWorker({collect,publish,signal,wait=waitForWorker,onFailure,onRecovery}:WorkerOptions):Promise<void>{
  let last:bigint|undefined;
  let failures=0;
  while(!signal.aborted){
    try{
      const next=await collect();
      if(signal.aborted)break;
      // Never move the last-published watermark after a failed publish.
      // On restart a fresh hint is safe: subscribers recheck actual content.
      if(next!==last){await publish();last=next;}
      if(failures){try{onRecovery?.();}catch{/* diagnostics must not interrupt collection */}}
      failures=0;
    }catch{
      if(signal.aborted)break;
      failures=Math.min(failures+1,4);
      try{onFailure?.(failures);}catch{/* diagnostics must not interrupt retry */}
    }
    if(!signal.aborted)await wait(Math.min(WORKER_INTERVAL*2**failures,MAX_WORKER_BACKOFF),signal);
  }
}
