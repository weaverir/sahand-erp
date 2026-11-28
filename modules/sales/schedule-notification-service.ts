import 'server-only';
import { createHash } from 'node:crypto';
import { prisma } from '@/libs/prisma';
import { DeskError, type Desk } from './order-policy';
import { loadRecentTimelineEventEntries } from './order-service';
import { parseScheduleRead } from './schedule-notification-policy';

function eventKey(key:string){return createHash('sha256').update('aps-timeline-v1:'+key).digest('hex');}
export async function readRecentTimelineEventsWithReceipts(actor:string,desk:Desk){
  return prisma.$transaction(async tx=>{
    const data=await loadRecentTimelineEventEntries(tx,actor,desk);
    const receipts=data.events.length?await tx.apsTimelineRead.findMany({
      where:{userId:actor,OR:data.events.map(x=>({baselineId:x.baselineId,kind:x.event.kind}))},
      select:{baselineId:true,kind:true},take:data.events.length+1,
    }):[];
    const read=new Set(receipts.map(x=>x.kind+':'+x.baselineId));
    const events=data.events.map(x=>({...x.event,eventKey:eventKey(x.key),read:read.has(x.key)}));
    return {...data,events,unreadCount:events.filter(x=>!x.read).length};
  },{isolationLevel:'RepeatableRead',timeout:15000});
}
export async function markScheduleNotificationRead(actor:string,desk:Desk,raw:unknown){
  const key=parseScheduleRead(raw);
  return prisma.$transaction(async tx=>{
    const data=await loadRecentTimelineEventEntries(tx,actor,desk);
    const entry=data.events.find(x=>eventKey(x.key)===key);
    if(!entry)throw new DeskError('رخداد در فهرست جاری قابل مشاهده نیست. فهرست را به‌روز کنید.',404);
    // Composite key and ON CONFLICT DO NOTHING preserve the original read time on retries.
    await tx.apsTimelineRead.createMany({data:[{userId:actor,baselineId:entry.baselineId,kind:entry.event.kind}],skipDuplicates:true});
    return {eventKey:key,read:true as const};
  },{isolationLevel:'Serializable',timeout:15000});
}
