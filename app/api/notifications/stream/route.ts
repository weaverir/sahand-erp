import {NextRequest} from 'next/server';
import {authenticateRequest} from '@/modules/auth/auth.middleware';
import {authExceptionResponse} from '@/modules/auth/api-error-response';
import {readNotifications} from '@/modules/notifications/service';
import {STREAM_INTERVAL,STREAM_LIFETIME} from '@/modules/notifications/policy';
import {subscribeNotificationWake} from '@/modules/notifications/wake-hub';

// Wake-ups are hints, never authorization or delivery evidence. Keep the old
// periodic snapshot to recover missed signals, deadline changes and revocations.
export async function GET(request:NextRequest){
  try{
    const user=await authenticateRequest(request);
    const encoder=new TextEncoder();let stopped=false;let timer:ReturnType<typeof setTimeout>|undefined;
    let unsubscribe:()=>void=()=>{};
    let stop:()=>void=()=>{};
    const cleanup=()=>{if(timer!==undefined)clearTimeout(timer);timer=undefined;unsubscribe();request.signal.removeEventListener('abort',stop);};
    const stream=new ReadableStream<Uint8Array>({
      start(controller){
        const started=Date.now();let busy=false;let pending=false;let scheduledAt=Infinity;
        let lastSent=0;let lastContent='';let lastRead=0;
        stop=()=>{if(stopped)return;stopped=true;cleanup();try{controller.close();}catch{/* already closed */}};
        request.signal.addEventListener('abort',stop,{once:true});
        if(request.signal.aborted){stop();return;}
        function schedule(delay:number){
          if(stopped)return;
          const at=Date.now()+delay;
          if(timer!==undefined&&scheduledAt<=at)return;
          if(timer!==undefined)clearTimeout(timer);
          scheduledAt=at;timer=setTimeout(()=>{timer=undefined;scheduledAt=Infinity;void tick();},delay);
        }
        function wake(){
          if(stopped)return;
          if(busy){pending=true;return;}
          schedule(Math.max(0,1000-(Date.now()-lastRead)));
        }
        async function tick(){
          if(stopped||busy)return;
          if(Date.now()-started>=STREAM_LIFETIME){stop();return;}
          busy=true;pending=false;lastRead=Date.now();
          try{
            const current=await authenticateRequest(request);
            if(stopped)return;
            if(current.id!==user.id){stop();return;}
            const snapshot=await readNotifications(current.id);
            if(stopped)return;
            // Ignore checkedAt when comparing authorized content. Unrelated events
            // do not emit extra snapshots (and thus do not reveal their payload).
            const {items,enabled,unreadCount,limited}=snapshot;
            const content=JSON.stringify({items,enabled,unreadCount,limited});
            if(content!==lastContent||Date.now()-lastSent>=STREAM_INTERVAL){
              if((controller.desiredSize??0)<=0){stop();return;}
              controller.enqueue(encoder.encode(`retry: 3000\nevent: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`));
              lastSent=Date.now();lastContent=content;
            }
          }catch{
            if(!stopped){try{controller.enqueue(encoder.encode('event: unavailable\ndata: {}\n\n'));}catch{/* disconnected */}stop();}
          }finally{
            busy=false;
            if(!stopped){schedule(Math.max(0,STREAM_INTERVAL-(Date.now()-lastSent)));if(pending)wake();}
          }
        }
        try{unsubscribe=subscribeNotificationWake(wake);}catch{/* periodic fallback */}
        void tick();
      },
      cancel(){stopped=true;cleanup();},
    });
    return new Response(stream,{headers:{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'private, no-store, no-transform','X-Accel-Buffering':'no'}});
  }catch(e){const response=authExceptionResponse(e);response.headers.set('Cache-Control','private, no-store');return response;}
}
