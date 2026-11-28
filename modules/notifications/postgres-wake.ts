import 'server-only';
import {Client} from 'pg';

// No entity, user, event or permission data travels on this shared channel.
export const WAKE_CHANNEL='sahand_notification_wake_v1';
type WakeConnection={
  connect:()=>Promise<void>;
  listen:()=>Promise<void>;
  close:()=>Promise<void>;
  onWake:(callback:()=>void)=>void;
  onDisconnect:(callback:()=>void)=>void;
};
export function createPostgresWakeHub(factory:()=>WakeConnection,initialRetry=2000){
  const subscribers=new Set<()=>void>();
  let current:WakeConnection|undefined;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let closing=false;
  let failures=0;
  function emit(){for(const callback of [...subscribers]){try{callback();}catch{/* isolate subscribers */}}}
  function schedule(delay:number){
    if(!subscribers.size||current||closing||timer!==undefined)return;
    timer=setTimeout(()=>{timer=undefined;void start();},delay);
  }
  function close(connection:WakeConnection,failed:boolean){
    if(current!==connection)return;
    current=undefined;closing=true;
    if(failed)failures=Math.min(failures+1,4);
    // Keep error handlers attached until the driver finishes closing.
    void Promise.resolve().then(()=>connection.close()).catch(()=>{}).finally(()=>{
      closing=false;
      schedule(failed?Math.min(initialRetry*2**(failures-1),30000):0);
    });
  }
  async function start(){
    if(!subscribers.size||current||closing)return;
    let connection:WakeConnection;
    try{connection=factory();}catch{failures=Math.min(failures+1,4);schedule(Math.min(initialRetry*2**(failures-1),30000));return;}
    current=connection;
    try{
      connection.onDisconnect(()=>close(connection,true));
      connection.onWake(()=>{if(current===connection)emit();});
      await connection.connect();
      if(current!==connection)return;
      await connection.listen();
      if(current!==connection)return;
      failures=0;
      // LISTEN first, then trigger an authorized read to cover startup/reconnect races.
      emit();
    }catch{close(connection,true);}
  }
  return {subscribe(callback:()=>void){
    // Unique wrapper means two subscriptions with the same callback are independent.
    const subscriber=()=>callback();subscribers.add(subscriber);schedule(0);
    let closed=false;
    return ()=>{
      if(closed)return;closed=true;subscribers.delete(subscriber);
      if(!subscribers.size){
        if(timer!==undefined)clearTimeout(timer);timer=undefined;failures=0;
        if(current)close(current,false);
      }
    };
  }};
}
function createConnection():WakeConnection{
  // LISTEN requires a session connection, not a transaction-mode pooler.
  const connectionString=process.env.NOTIFICATION_LISTEN_DATABASE_URL||process.env.DATABASE_URL;
  if(!connectionString)throw new Error('Notification database is not configured');
  const client=new Client({connectionString,connectionTimeoutMillis:5000,query_timeout:5000,keepAlive:true,application_name:'sahand-notification-listener'});
  return {
    connect:async()=>{await client.connect();},
    listen:async()=>{await client.query('LISTEN sahand_notification_wake_v1');},
    close:async()=>{await client.end();},
    onWake:callback=>{client.on('notification',message=>{if(message.channel===WAKE_CHANNEL)callback();});},
    onDisconnect:callback=>{client.on('error',callback);client.on('end',callback);},
  };
}
const shared=globalThis as typeof globalThis & {sahandPostgresWakeV1?:ReturnType<typeof createPostgresWakeHub>};
export function subscribePostgresWake(callback:()=>void){
  const hub=shared.sahandPostgresWakeV1??=createPostgresWakeHub(createConnection);
  return hub.subscribe(callback);
}
