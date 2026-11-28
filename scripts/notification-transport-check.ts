// Read-only diagnostic with respect to application tables; a private test channel.
import 'dotenv/config';
import {randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {prisma} from '@/libs/prisma';

async function main(){
  const connectionString=process.env.NOTIFICATION_LISTEN_DATABASE_URL||process.env.DATABASE_URL;
  if(!connectionString)throw new Error('Notification database is not configured');
  const channel='sahand_check_'+randomUUID().replaceAll('-','');
  const client=new Client({connectionString,connectionTimeoutMillis:5000,query_timeout:5000,application_name:'sahand-notification-check'});
  let timer:ReturnType<typeof setTimeout>|undefined;
  let disconnected=false;
  let finish:(ok:boolean)=>void=()=>{};
  client.on('error',()=>{disconnected=true;finish(false);});
  client.on('end',()=>{disconnected=true;finish(false);});
  client.on('notification',message=>{if(message.channel===channel&&message.payload==='probe')finish(true);});
  try{
    await client.connect();
    // Only a local UUID-derived identifier, never a client-supplied SQL fragment.
    await client.query(`LISTEN ${channel}`);
    const received=new Promise<boolean>(resolve=>{finish=resolve;timer=setTimeout(()=>resolve(false),5000);});
    if(disconnected)finish(false);
    await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT 1::int AS sent FROM pg_notify(${channel}, 'probe')`;
    },{maxWait:1000,timeout:4000});
    if(!await received)throw new Error('LISTEN/NOTIFY probe not received');
    console.info('[notifications] PostgreSQL LISTEN/NOTIFY probe passed');
  }finally{
    if(timer!==undefined)clearTimeout(timer);
    try{await client.end();}finally{await prisma.$disconnect();}
  }
}
void main().catch(()=>{console.error('[notifications] PostgreSQL LISTEN/NOTIFY probe failed');process.exitCode=1;});
