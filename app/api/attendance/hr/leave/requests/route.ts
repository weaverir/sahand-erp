import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/libs/prisma';
import { getLeaveReviewerContext, canReviewCurrentLeave } from '@/modules/attendance/leave-reviewer-context';
import { authorizeGlobalRequest } from '@/modules/auth/auth.middleware';
export async function GET(request: NextRequest) {
  let userId: string;
  try { userId = (await authorizeGlobalRequest(request,'attendance.attendance.view')).user.id; } catch { return NextResponse.json({error:'دسترسی ندارید.'},{status:403}); }
  const requests=await prisma.leaveRequest.findMany({orderBy:{createdAt:'desc'},take:100,include:{employee:{select:{fullName:true}},employeeAssignment:{select:{organizationUnitId:true,managerAssignmentId:true,organizationUnit:{select:{name:true}}}},approvalSteps:{orderBy:{stepOrder:'asc'}}}});
  const actor = await getLeaveReviewerContext(prisma,userId);
  return NextResponse.json({requests:requests.map(r=>({...r,canDecide:!!actor&&canReviewCurrentLeave(userId,actor,r)}))},{headers:{'Cache-Control':'no-store'}});
}
