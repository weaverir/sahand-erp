import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/modules/auth/auth.middleware";
import { prisma } from "@/libs/prisma";
import { getLeaveReviewerContext, canReviewCurrentLeave } from "@/modules/attendance/leave-reviewer-context";
import { nextUndecidedStep } from "@/modules/attendance/leave-request-policy";
export async function GET(request: NextRequest) {
  try {
    const user = await authenticateRequest(request);
    const actor = await getLeaveReviewerContext(prisma,user.id);
    if (!actor) return NextResponse.json({error:"دسترسی ندارید."},{status:403});
    const requests = await prisma.leaveRequest.findMany({ where: { employeeUserId: { not: user.id }, status: { in: ["PENDING","PARTIALLY_APPROVED"] } }, orderBy: [{createdAt:"desc"},{id:"desc"}], select: { id:true, employeeUserId:true, employee:{select:{fullName:true}}, employeeAssignment:{select:{managerAssignmentId:true,organizationUnitId:true,organizationUnit:{select:{name:true}}}}, status:true, startAt:true,endAt:true,leaveTypeKey:true,requestedMinutes:true,reason:true,approvalSteps:{select:{stepOrder:true,requiredRole:true,decision:true,decidedAt:true},orderBy:{stepOrder:"asc"}} } });
    const eligible = requests.filter(r => canReviewCurrentLeave(user.id,actor,r)).map(r => ({id:r.id, employee:r.employee.fullName, unit:r.employeeAssignment.organizationUnit.name, status:r.status, startAt:r.startAt,endAt:r.endAt,leaveTypeKey:r.leaveTypeKey,requestedMinutes:r.requestedMinutes,reason:r.reason,approvalSteps:r.approvalSteps,requiredRole:nextUndecidedStep(r.approvalSteps)?.requiredRole,stepOrder:nextUndecidedStep(r.approvalSteps)?.stepOrder}));
    return NextResponse.json({requests:eligible},{headers:{"Cache-Control":"private, no-store"}});
  } catch (e) { const status = e instanceof Error && "statusCode" in e && typeof e.statusCode === "number" ? e.statusCode : 500; return NextResponse.json({error:status===500?"خطای داخلی سرور.":"دسترسی ندارید."},{status}); }
}
