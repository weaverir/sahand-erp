// Run separately from Next.js (Node with the react-server condition for server-only imports).
import 'dotenv/config';
import {prisma} from '@/libs/prisma';
import {collectNotificationOutbox} from '@/modules/notifications/outbox';
import {runNotificationWorker} from '@/modules/notifications/worker-loop';

async function main(){
  const controller=new AbortController();
  const stop=()=>controller.abort();
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  console.info('[notifications] Worker started');
  let ready=false;
  try{
    await runNotificationWorker({
      collect:collectNotificationOutbox,
      publish:async()=>{
        // SELECT a supported scalar rather than deserializing PostgreSQL void.
        // Called only after the independent journal transaction has committed.
        await prisma.$transaction(async tx=>{
          await tx.$queryRaw`SELECT 1::int AS sent FROM pg_notify('sahand_notification_wake_v1', '')`;
        },{maxWait:1000,timeout:4000});
        if(!ready){ready=true;console.info('[notifications] Initial collection and wake completed');}
      },
      signal:controller.signal,
      onFailure:()=>console.warn('[notifications] Collection or wake failed; retrying'),
      onRecovery:()=>console.info('[notifications] Worker recovered'),
    });
  }finally{
    process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);
    await prisma.$disconnect();
  }
}
void main().catch(()=>{console.error('[notifications] Worker stopped unexpectedly');process.exitCode=1;});
