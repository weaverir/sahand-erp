import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { OvertimeError } from "@/modules/attendance/scheduled-overtime-service";
import { parseReviewBatchInput } from "@/modules/attendance/monthly-review-batch-contract";
import { readReviewBatch, saveReviewBatch, readPeriodReviewReadiness } from "@/modules/attendance/monthly-review-batch-service";
const headers={"Cache-Control":"private, no-store"};
const fail=(error:string,status:number)=>NextResponse.json({error},{status,headers});
function handle(e:unknown){if(e instanceof OvertimeError)return fail(e.message,e.status);if(e instanceof Prisma.PrismaClientKnownRequestError&&["P2002","P2034"].includes(e.code))return fail("شواهد هم‌زمان تغییر کرده است؛ دوباره بررسی کنید.",409);console.error("monthly review batch",e);return fail("عملیات گروهی ناموفق بود.",500);}
export async function GET(request:NextRequest){
  let auth;try{auth=await authorizeGlobalRequest(request,"attendance.attendance.update");}catch{return fail("مجوز کافی ندارید.",403);}
  const q=request.nextUrl.searchParams,periodId=q.get("periodId")??"",page=q.get("page")??"";
  if([...q.keys()].sort().join(",")==="mode,periodId"&&q.get("mode")==="readiness"&&/^[a-zA-Z0-9_-]{1,128}$/.test(periodId)){
    try{return NextResponse.json(await readPeriodReviewReadiness({userId:auth.user.id,assignmentId:auth.assignmentId},periodId),{headers});}catch(e){return handle(e);}
  }
  if([...q.keys()].sort().join(",")!=="page,periodId"||! /^[a-zA-Z0-9_-]{1,128}$/.test(periodId)||! /^[1-9]\d{0,3}$/.test(page))return fail("پارامتر نامعتبر است.",400);
  try{return NextResponse.json(await readReviewBatch({userId:auth.user.id,assignmentId:auth.assignmentId},periodId,Number(page)),{headers});}catch(e){return handle(e);}
}
export async function POST(request:NextRequest){
  let auth;try{assertSameOriginRequest(request);auth=await authorizeGlobalRequest(request,"attendance.attendance.update");}catch{return fail("مجوز کافی ندارید.",403);}
  let input;try{const text=await request.text();if(text.length>8192)return fail("درخواست بزرگ است.",413);input=parseReviewBatchInput(JSON.parse(text));}catch{return fail("درخواست نامعتبر است.",400);}
  try{return NextResponse.json(await saveReviewBatch({userId:auth.user.id,assignmentId:auth.assignmentId},input),{headers});}catch(e){return handle(e);}
}
