import { createHash, timingSafeEqual } from 'node:crypto';
import { DeskError, parseCommand, type Intake } from './order-policy';

// Single trusted CRM server; disabled by default. The server stores only a digest of the API token.
export function authenticateCrm(headers:Headers,config:{enabled?:string;tokenHash?:string;actorId?:string}):string{
  if(config.enabled!=='enabled'||!config.tokenHash||!/^[a-f0-9]{64}$/.test(config.tokenHash)||!config.actorId||!/^[A-Za-z0-9_-]{2,128}$/.test(config.actorId))throw new DeskError('CRM integration unavailable.',503);
  const token=headers.get('authorization');
  if(headers.has('origin')||headers.has('cookie')||!token||!/^Bearer [a-f0-9]{64}$/.test(token))throw new DeskError('Unauthorized CRM request.',401);
  const hash=createHash('sha256').update(token.slice(7),'utf8').digest();
  if(!timingSafeEqual(hash,Buffer.from(config.tokenHash,'hex')))throw new DeskError('Unauthorized CRM request.',401);
  return config.actorId;
}
export function parseCrmIntake(raw:unknown):Intake{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new DeskError('Invalid CRM order.',400);
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).some(k=>!['externalReference','customerCode','requestedDate','lines'].includes(k)))throw new DeskError('Unknown CRM order field.',400);
  if(typeof r.externalReference!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(r.externalReference))throw new DeskError('Invalid CRM reference.',400);
  const input=parseCommand({action:'CREATE',reference:r.externalReference,customerCode:r.customerCode,requestedDate:r.requestedDate,lines:r.lines});
  if(input.action!=='CREATE')throw new DeskError('Invalid CRM order.',400);
  return input;
}
export function crmPayloadHash(input:Intake){return createHash('sha256').update('crm-intake-v1:'+JSON.stringify(input)).digest('hex');}
export function parseCrmStatusQuery(params:URLSearchParams){
  const values=params.getAll('externalReference');
  if([...params.keys()].length!==1||values.length!==1||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(values[0]))throw new DeskError('Invalid CRM reference query.',400);
  return values[0];
}
