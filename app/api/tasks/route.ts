import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest, assertSameOriginRequest } from '@/modules/auth/auth.middleware';
import { authExceptionResponse } from '@/modules/auth/api-error-response';
import { readTasks, actTask } from '@/modules/tasks/service';
import { TaskError } from '@/modules/tasks/policy';
const headers={'Cache-Control':'private, no-store'};
function failure(e:unknown){if(e instanceof TaskError)return NextResponse.json({error:e.message},{status:e.statusCode,headers});const r=authExceptionResponse(e);r.headers.set('Cache-Control','private, no-store');return r;}
export async function GET(request:NextRequest){try{
  const user=await authenticateRequest(request);const q=request.nextUrl.searchParams;
  for(const k of q.keys())if(!['page','scope','taskId'].includes(k)||q.getAll(k).length!==1)throw new TaskError('فیلتر نامعتبر است.');
  const page=q.get('page')??'1',scope=q.get('scope')??'mine',taskId=q.get('taskId')??undefined;
  if(!/^[1-9]\d{0,3}$/.test(page)||(scope!=='mine'&&scope!=='oversight')||(taskId!==undefined&&!/^[a-zA-Z0-9_-]{1,80}$/.test(taskId)))throw new TaskError('فیلتر نامعتبر است.');
  return NextResponse.json({data:await readTasks(user.id,Number(page),scope,taskId)},{headers});
}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{
  assertSameOriginRequest(request);const user=await authenticateRequest(request);
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new TaskError('نوع محتوا نامعتبر است.',415);
  const reader=request.body?.getReader();if(!reader)throw new TaskError('بدنه نامعتبر است.');
  const decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();throw new TaskError('حجم درخواست بیش از حد مجاز است.',413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){if(e instanceof TaskError)throw e;throw new TaskError('بدنه نامعتبر است.');}finally{reader.releaseLock();}
  let body:unknown;try{body=JSON.parse(raw);}catch{throw new TaskError('JSON نامعتبر است.');}
  return NextResponse.json({data:await actTask(user.id,body)},{headers});
}catch(e){return failure(e);}}
