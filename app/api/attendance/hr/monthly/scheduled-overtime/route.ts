import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { OvertimeError, parseOvertimeInput, parseOvertimeScope, readScheduledOvertime, saveScheduledOvertime } from "@/modules/attendance/scheduled-overtime-service";

const headers = {"Cache-Control":"private, no-store"};
const fail = (error:string,status:number)=>NextResponse.json({error},{status,headers});
function handle(error:unknown) {
  if (error instanceof OvertimeError) return fail(error.message,error.status);
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002","P2034"].includes(error.code)) return fail("تصمیم یا دوره هم‌زمان تغییر کرده است؛ تازه‌سازی کنید.",409);
  console.error("scheduled overtime",error);
  return fail("عملیات اضافه‌کاری انجام نشد.",500);
}
export async function GET(request:NextRequest) {
  let auth;
  try { auth=await authorizeGlobalRequest(request,"attendance.attendance.update"); } catch { return fail("مجوز کافی ندارید.",403); }
  try {
    const params=request.nextUrl.searchParams;
    if ([...params.keys()].sort().join(",")!=="employeeUserId,periodId,workDate") return fail("پارامتر نامعتبر است.",400);
    const scope=parseOvertimeScope(Object.fromEntries(params));
    const result=await readScheduledOvertime({userId:auth.user.id,assignmentId:auth.assignmentId},scope);
    return NextResponse.json(result,{headers});
  } catch(error) { return handle(error); }
}
export async function POST(request:NextRequest) {
  let auth;
  try { assertSameOriginRequest(request); auth=await authorizeGlobalRequest(request,"attendance.attendance.update"); } catch { return fail("مجوز کافی ندارید.",403); }
  let body:unknown;
  try { const raw=await request.text(); if(raw.length>8192)return fail("درخواست بزرگ است.",413); body=JSON.parse(raw); } catch {return fail("درخواست نامعتبر است.",400);}
  try {
    const result=await saveScheduledOvertime({userId:auth.user.id,assignmentId:auth.assignmentId},parseOvertimeInput(body));
    return NextResponse.json(result,{headers});
  } catch(error) { return handle(error); }
}
