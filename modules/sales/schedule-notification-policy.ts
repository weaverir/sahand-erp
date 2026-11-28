import { DeskError, type Desk } from './order-policy';

export function parseScheduleNotificationQuery(query:URLSearchParams):{desk:Desk;summary:boolean}{
  for(const key of query.keys())if(!['desk','summary'].includes(key)||query.getAll(key).length!==1)throw new DeskError('پارامتر اعلان نامعتبر است.',400);
  const desk=query.get('desk'),summary=query.get('summary');
  if((desk!=='sales'&&desk!=='production')||(summary!==null&&summary!=='1'))throw new DeskError('پارامتر اعلان نامعتبر است.',400);
  return {desk,summary:summary==='1'};
}
export function parseScheduleRead(raw:unknown):string{
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==1||!('eventKey' in raw)||typeof raw.eventKey!=='string'||!/^[a-f0-9]{64}$/.test(raw.eventKey))throw new DeskError('شناسه رخداد نامعتبر است.',400);
  return raw.eventKey;
}
