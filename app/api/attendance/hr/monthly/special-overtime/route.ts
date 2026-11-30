import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { OvertimeError } from "@/modules/attendance/scheduled-overtime-service";
import { parseSpecialInput, parseSpecialScope, readSpecialOvertime, saveSpecialOvertime } from "@/modules/attendance/special-overtime-service";
const headers={"Cache-Control":"private, no-store"};
const fail=(error:string,status:number)=>NextResponse.json({error},{status,headers});
function handle(error:unknown){if(error instanceof OvertimeError)return fail(error.message,error.status);if(error instanceof Prisma.PrismaClientKnownRequestError&&["P2002","P2034"].includes(error.code))return fail("دوره تغییر کرده است؛ تازه‌سازی کنید.",409);console.error("special overtime",error);return fail("عملیات انجام نشد.",500);}
export async function GET(request:NextRequest){
  let auth;try{auth=await authorizeGlobalRequest(request,"attendance.attendance.update");}catch{return fail("مجوز کافی ندارید.",403);}
  try{const p=request.nextUrl.searchParams;if([...p.keys()].sort().join(",")!=="civilDate,employeeUserId,periodId,recordId,workDate")return fail("پارامتر نامعتبر است.",400);return NextResponse.json(await readSpecialOvertime({userId:auth.user.id,assignmentId:auth.assignmentId},parseSpecialScope(Object.fromEntries(p))),{headers});}catch(e){return handle(e);}
}
export async function POST(request:NextRequest){
  let auth;try{assertSameOriginRequest(request);auth=await authorizeGlobalRequest(request,"attendance.attendance.update");}catch{return fail("مجوز کافی ندارید.",403);}
  let body:unknown;try{const raw=await request.text();if(raw.length>32768)return fail("درخواست بزرگ است.",413);body=JSON.parse(raw);}catch{return fail("درخواست نامعتبر است.",400);}
  try{return NextResponse.json(await saveSpecialOvertime({userId:auth.user.id,assignmentId:auth.assignmentId},parseSpecialInput(body)),{headers});}catch(e){return handle(e);}
}
