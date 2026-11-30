import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { OvertimeError } from "@/modules/attendance/scheduled-overtime-service";
import { parseReviewScope, parseReviewInput, readReviewSnapshot, saveReviewSnapshot } from "@/modules/attendance/monthly-review-snapshot-service";
const headers={"Cache-Control":"private, no-store"};
const fail=(error:string,status:number)=>NextResponse.json({error},{status,headers});
function handle(e:unknown){if(e instanceof OvertimeError)return fail(e.message,e.status);if(e instanceof Prisma.PrismaClientKnownRequestError&&["P2002","P2034"].includes(e.code))return fail("نسخه هم‌زمان تغییر کرده است؛ دوباره بررسی کنید.",409);console.error("monthly review snapshot",e);return fail("ثبت نسخه بازبینی ناموفق بود.",500);}
export async function GET(request:NextRequest){
  let auth;try{auth=await authorizeGlobalRequest(request,"attendance.attendance.update");}catch{return fail("مجوز کافی ندارید.",403);}
  try{const q=request.nextUrl.searchParams;if([...q.keys()].sort().join(",")!=="employeeUserId,periodId")return fail("پارامتر نامعتبر است.",400);return NextResponse.json(await readReviewSnapshot({userId:auth.user.id,assignmentId:auth.assignmentId},parseReviewScope(Object.fromEntries(q))),{headers});}catch(e){return handle(e);}
}
export async function POST(request:NextRequest){
  let auth;try{assertSameOriginRequest(request);auth=await authorizeGlobalRequest(request,"attendance.attendance.update");}catch{return fail("مجوز کافی ندارید.",403);}
  let body:unknown;try{const raw=await request.text();if(raw.length>8192)return fail("درخواست بزرگ است.",413);body=JSON.parse(raw);}catch{return fail("درخواست نامعتبر است.",400);}
  try{return NextResponse.json(await saveReviewSnapshot({userId:auth.user.id,assignmentId:auth.assignmentId},parseReviewInput(body)),{headers});}catch(e){return handle(e);}
}
