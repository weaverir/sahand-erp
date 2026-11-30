import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@/generated/prisma/client';
import { assertSameOriginRequest, authorizeGlobalRequest } from '@/modules/auth/auth.middleware';
import { OvertimeError } from '@/modules/attendance/scheduled-overtime-service';
import { parseFinalReleaseInput } from '@/modules/attendance/monthly-final-release-contract';
import { readFinalRelease, saveFinalRelease } from '@/modules/attendance/monthly-final-release-service';
const headers={'Cache-Control':'private, no-store'};
const fail=(error:string,status:number)=>NextResponse.json({error},{status,headers});
function handle(e:unknown){if(e instanceof OvertimeError)return fail(e.message,e.status);if(e instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2034','P2004'].includes(e.code))return fail('شواهد یا نسخه دوره تغییر کرده است؛ دوباره بررسی کنید.',409);console.error('monthly final release',e);return fail('ثبت یا دریافت سند نهایی انجام نشد.',500);}
export async function GET(request:NextRequest){
  let auth;try{auth=await authorizeGlobalRequest(request,'attendance.attendance.update');}catch{return fail('مجوز کافی ندارید.',403);}
  const q=request.nextUrl.searchParams,periodId=q.get('periodId')??'',keys=[...q.keys()].sort().join(',');
  const exportData=keys==='mode,periodId'&&q.get('mode')==='export';
  if(!/^[a-zA-Z0-9_-]{1,128}$/.test(periodId)||(!exportData&&keys!=='periodId'))return fail('پارامتر نامعتبر است.',400);
  try{return NextResponse.json(await readFinalRelease({userId:auth.user.id,assignmentId:auth.assignmentId},periodId,exportData),{headers});}catch(e){return handle(e);}
}
export async function POST(request:NextRequest){
  let auth;try{assertSameOriginRequest(request);auth=await authorizeGlobalRequest(request,'attendance.attendance.update');}catch{return fail('مجوز کافی ندارید.',403);}
  let input;try{const text=await request.text();if(text.length>4096)return fail('درخواست نامعتبر است.',413);input=parseFinalReleaseInput(JSON.parse(text));}catch{return fail('درخواست نامعتبر است.',400);}
  try{return NextResponse.json(await saveFinalRelease({userId:auth.user.id,assignmentId:auth.assignmentId},input),{headers});}catch(e){return handle(e);}
}
