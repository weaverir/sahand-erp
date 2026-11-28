export const TASK_PERMISSIONS = {
  view: 'correspondence.task.view', create: 'correspondence.task.create',
  update: 'correspondence.task.update', review: 'correspondence.task.review',
  oversight: 'correspondence.task.oversight',
} as const;
export const TASK_STATUSES = ['OPEN','IN_PROGRESS','SUBMITTED','COMPLETED','CANCELLED'] as const;
export type TaskStatus = typeof TASK_STATUSES[number];
export type TaskAction = 'PROGRESS'|'SUBMIT'|'RETURN'|'APPROVE'|'CANCEL';
export type TaskCommand = {action:'CREATE'; requestId:string; targetAssignmentId:string; title:string; description:string; dueAt:Date; priority:'NORMAL'|'URGENT'; letterId:string|null} | {action:TaskAction; taskId:string; expectedVersion:number; note:string; progress?:number};
export class TaskError extends Error { constructor(message:string, public statusCode=400){super(message);} }
function invalid():never {throw new TaskError('ورودی وظیفه نامعتبر است.');}
function record(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))invalid();return v as Record<string,unknown>;}
function exact(o:Record<string,unknown>,keys:string[]){if(Object.keys(o).some(k=>!keys.includes(k)))invalid();}
function id(v:unknown):string {if(typeof v!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(v))invalid();return v;}
function text(v:unknown,max:number):string {if(typeof v!=='string'||!v.trim()||v.trim().length>max||/\u0000/.test(v))invalid();return v.trim();}
export function parseTaskCommand(raw:unknown,now:Date):TaskCommand {
  const o=record(raw);
  if(o.action==='CREATE'){
    exact(o,['action','requestId','targetAssignmentId','title','description','dueAt','priority','letterId']);
    if(typeof o.requestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(o.requestId))invalid();
    if(o.priority!=='NORMAL'&&o.priority!=='URGENT')invalid();
    if(typeof o.dueAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(o.dueAt))invalid();
    const dueAt=new Date(o.dueAt);
    if(!Number.isFinite(+dueAt)||dueAt.toISOString()!==o.dueAt||+dueAt<=+now||+dueAt>+now+366*86400000)invalid();
    return {action:'CREATE',requestId:o.requestId,targetAssignmentId:id(o.targetAssignmentId),title:text(o.title,200),description:text(o.description,10000),dueAt,priority:o.priority,letterId:o.letterId==null?null:id(o.letterId)};
  }
  if(o.action!=='PROGRESS'&&o.action!=='SUBMIT'&&o.action!=='RETURN'&&o.action!=='APPROVE'&&o.action!=='CANCEL')invalid();
  exact(o,o.action==='PROGRESS'?['action','taskId','expectedVersion','note','progress']:['action','taskId','expectedVersion','note']);
  if(typeof o.expectedVersion!=='number'||!Number.isInteger(o.expectedVersion)||o.expectedVersion<0||o.expectedVersion>=2147483646)invalid();
  const result:TaskCommand={action:o.action,taskId:id(o.taskId),expectedVersion:o.expectedVersion,note:text(o.note,5000)};
  if(o.action==='PROGRESS'){if(typeof o.progress!=='number'||!Number.isInteger(o.progress)||o.progress<0||o.progress>99)invalid();result.progress=o.progress;}
  return result;
}
export function taskActions(task:{status:TaskStatus;creatorUserId:string;targetUserId:string},actor:string,grants:{update:boolean;review:boolean},active:{creator:boolean;target:boolean}):TaskAction[]{
  if(task.creatorUserId===task.targetUserId)return [];
  if(task.targetUserId===actor&&grants.update&&active.target&&['OPEN','IN_PROGRESS'].includes(task.status))return ['PROGRESS','SUBMIT'];
  if(task.creatorUserId===actor&&grants.review&&active.creator){if(task.status==='SUBMITTED')return ['APPROVE','RETURN','CANCEL'];if(task.status==='OPEN'||task.status==='IN_PROGRESS')return ['CANCEL'];}
  return [];
}
export function taskTransition(task:{status:TaskStatus;progress:number;version:number},command:Exclude<TaskCommand,{action:'CREATE'}>,allowed:TaskAction[]){
  if(!allowed.includes(command.action))throw new TaskError('اجازه این اقدام در مرحله فعلی را ندارید.',403);
  if(task.version!==command.expectedVersion)throw new TaskError('نسخه وظیفه تغییر کرده است؛ دوباره دریافت کنید.',409);
  switch(command.action){
    case 'PROGRESS': return {status:'IN_PROGRESS' as const,progress:command.progress!};
    case 'SUBMIT': return {status:'SUBMITTED' as const,progress:100};
    case 'APPROVE': return {status:'COMPLETED' as const,progress:100};
    case 'RETURN': return {status:'IN_PROGRESS' as const,progress:0};
    case 'CANCEL': return {status:'CANCELLED' as const,progress:task.progress};
  }
}
export function isOverdue(task:{status:TaskStatus;dueAt:Date},now:Date){return (task.status==='OPEN'||task.status==='IN_PROGRESS')&&+task.dueAt<=+now;}
