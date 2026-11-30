import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/libs/prisma";
import { authenticateRequest } from "@/modules/auth/auth.middleware";
import { currentJalaliMonth, getJalaliMonthBounds } from "@/modules/attendance/jalali-monthly-period";
import { applyApprovedCorrections, type CorrectionRequest } from "@/modules/attendance/attendance-correction-policy";
import { buildWorktimeCalendar } from "@/modules/attendance/worktime-calendar-view";
import { previewMonthlyWorkFromDatabase } from "@/modules/attendance/monthly-work-db";

const headers={"Cache-Control":"private, no-store"};
const fail=(error:string,status:number)=>NextResponse.json({error},{status,headers});
export async function GET(request:NextRequest){
  let userId:string;
  try{userId=(await authenticateRequest(request)).id;}catch{return fail("ورود به حساب کاربری لازم است.",401);}
  const params=request.nextUrl.searchParams,now=new Date();
  const current=currentJalaliMonth(now);
  const y=params.get("year"),m=params.get("month");
  if([...params.keys()].sort().join(",")!=="month,year"||!y||!m||!/^\d{4}$/.test(y)||!/^([1-9]|1[0-2])$/.test(m))return fail("ماه نامعتبر است.",400);
  const year=Number(y),month=Number(m);
  if(year<1402||year>current.year||(year===current.year&&month>current.month))return fail("ماه نامعتبر است.",400);
  try{
    const bounds=getJalaliMonthBounds(year,month);
    const data=await prisma.$transaction(async tx=>{
      const period=await tx.attendanceMonthlyPeriod.findUnique({where:{jalaliYear_jalaliMonth:{jalaliYear:year,jalaliMonth:month}},select:{id:true,startsAt:true,endsAt:true,status:true}});
      if(!period){
        // Attendance history must not depend on HR opening a payroll period.
        // Use own effective punches only; no invented totals or period creation.
        const first=new Date(+bounds.startsAt+210*60000);
        const end=new Date(+bounds.endsAt+210*60000);
        const dates:string[]=[];
        for(let t=+first;t<+end;t+=86400000)dates.push(new Date(t).toISOString().slice(0,10));
        const records=await tx.attendanceRecord.findMany({where:{employeeAssignment:{userId},OR:[
          {workDate:{gte:new Date(+first-3*86400000),lt:new Date(+end+3*86400000)}},
          {events:{some:{occurredAt:{gte:bounds.startsAt,lt:bounds.endsAt}}}},
          {adjustments:{some:{status:"APPROVED",proposedOccurredAt:{gte:bounds.startsAt,lt:bounds.endsAt}}}},
        ]},select:{events:{select:{id:true,eventType:true,occurredAt:true}},adjustments:true}});
        const streams=records.map(record=>{
          const adjustments:CorrectionRequest[]=record.adjustments.map(a=>({...a,status:a.status==="CANCELLED"?"REJECTED":a.status}));
          return applyApprovedCorrections({events:record.events,adjustments}).map(e=>({type:e.eventType,occurredAt:e.occurredAt}));
        });
        return {year,month,calendar:buildWorktimeCalendar(dates,streams,now),previewOnly:true,totals:null};
      }
      if(+period.startsAt!==+bounds.startsAt||+period.endsAt!==+bounds.endsAt)throw Error("Unexpected period bounds");
      const preview=await previewMonthlyWorkFromDatabase(period.id,userId,tx,now);
      if(!("calendarPreview" in preview)||!preview.calendarPreview)throw Error("Calendar unavailable");
      const s=preview.unifiedWorkPreview;
      // Never serialize the HR diagnostic, employee identifiers, reasons, or decisions.
      return {year,month,calendar:preview.calendarPreview,previewOnly:true,totals:s?{
        presence:Object.values(s.civil).reduce((sum,b)=>sum+b.paidPresence,0),
        required:s.origin.required,
        remainingDeficit:s.origin.remainingDeficit,
        approvedOrdinaryOvertime:s.ordinary.approved,
        partial:!s.periodElapsed||s.reviewIssueCount>0||s.notElapsedIssueCount>0||s.unresolvedRecords>0||s.notElapsedRecords>0,
      }:null};
    },{isolationLevel:"RepeatableRead",timeout:30000});
    return NextResponse.json(data,{headers});
  }catch(error){console.error("personal worktime calendar",error);return fail("تقویم کارکرد در دسترس نیست.",500);}
}
