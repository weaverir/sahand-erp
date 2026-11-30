import "server-only";
import { prisma } from "@/libs/prisma";
import { CorrespondenceError, referralDirectory, requireReturnGrant } from "./service";
import { requireGrant } from "./workflow-template-service";
import { WORKFLOW_VIEW, WORKFLOW_EDIT, WorkflowTemplateError, parseWorkflowDefinition, conditionUnitIds } from "./workflow-template-policy";
import { parsePreviewInput, resolveWorkflowPreview, type WorkflowPreview, type PreviewAssignment } from "./workflow-preview-policy";
import { persianMonthKey } from "./policy";

/** Read-only diagnostic for explicitly authorized designers, not an execution or authorization token. */
export async function previewPublishedWorkflow(userId: string, raw: unknown): Promise<WorkflowPreview> {
  const input = parsePreviewInput(raw);
  return prisma.$transaction(async tx => {
    await requireGrant(tx,userId,WORKFLOW_VIEW);
    await requireGrant(tx,userId,WORKFLOW_EDIT);
    const version = await tx.correspondenceWorkflowVersion.findUnique({ where:{templateId_version:{templateId:input.templateId,version:input.version}},select:{name:true,definition:true,version:true} });
    if (!version) throw new WorkflowTemplateError("نسخه منتشرشده پیدا نشد.",404);
    const unitIds=conditionUnitIds(parseWorkflowDefinition(version.definition));
    if(unitIds.length){
      const units=await tx.organizationUnit.findMany({where:{id:{in:unitIds},status:"ACTIVE"},select:{id:true}});
      if(units.length!==unitIds.length)throw new WorkflowTemplateError("واحد شرط گردش دیگر فعال نیست؛ نسخه الگو را بررسی کنید.",409);
    }
    const now = new Date();
    const rows = await tx.employeeAssignment.findMany({ where:{status:"ACTIVE",startDate:{lte:now},OR:[{endDate:null},{endDate:{gt:now}}],user:{isActive:true,accessLevel:"ERP"}},take:2001,select:{id:true,userId:true,managerAssignmentId:true,organizationUnitId:true,responsibilityTitle:true,user:{select:{fullName:true}},organizationUnit:{select:{name:true}}} });
    const plan = resolveWorkflowPreview(version.definition,input.senderAssignmentId,rows.map(row=>({id:row.id,userId:row.userId,managerAssignmentId:row.managerAssignmentId,organizationUnitId:row.organizationUnitId,active:true,name:row.user.fullName,unit:row.organizationUnit.name,title:row.responsibilityTitle})));
    const issues: WorkflowPreview["issues"] = [];
    const visited = new Set([plan.sender.userId]);
    for (const stage of plan.stages) {
      // Ordinary first hop needs only the recorded direct manager, matching createLetter. Non-manager initial send and all later referrals use the same live policy as actual mutations.
      if (stage.index !== 0 || stage.directSend) {
        const permitted = await referralDirectory(tx,stage.from.userId,stage.from.id,stage.index===0?null:plan.sender.userId,now,visited,stage.directSend);
        if (stage.recipients.some(r=>!permitted.some(p=>p.id===r.id))) issues.push({stage:stage.index,message:"مجوز ارجاع یا محدوده مقصد برای یک یا چند گیرنده کافی نیست."});
      }
      for (const recipient of stage.recipients) visited.add(recipient.userId);
    }
    async function inspectGrant(actor: typeof plan.sender, permission: string, message: string) {
      try { await requireReturnGrant(tx,actor.userId,actor.id,permission); }
      catch (error) { if (!(error instanceof CorrespondenceError) || error.statusCode!==403) throw error; issues.push({stage:null,message}); }
    }
    for (const hop of plan.returnHops) await inspectGrant(hop.from,hop.permission,`مجوز بازگشت برای ${hop.from.name} (${hop.from.unit}) کافی نیست.`);
    await inspectGrant(plan.closer,"correspondence.close",`مجوز مختومه کردن برای ${plan.closer.name} (${plan.closer.unit}) کافی نیست.`);
    if (plan.priority==="URGENT") {
      const quota=await tx.correspondenceMonthlyQuota.findUnique({where:{userId_persianMonth:{userId:plan.sender.userId,persianMonth:persianMonthKey(now)}},select:{urgentUsed:true}});
      if (quota && quota.urgentUsed>=2) issues.push({stage:null,message:"سهمیه نامه فوری فرستنده در ماه جاری تکمیل شده است."});
    }
    const person = ({id,name,unit,title}: PreviewAssignment) => ({id,name,unit,title});
    return {...plan,sender:person(plan.sender),stages:plan.stages.map(stage=>({...stage,from:person(stage.from),recipients:stage.recipients.map(person)})),returnHops:plan.returnHops.map(hop=>({...hop,from:person(hop.from),to:person(hop.to)})),closer:person(plan.closer),issues,templateName:version.name,version:version.version,checkedAt:now.toISOString()};
  },{isolationLevel:"RepeatableRead",timeout:15000});
}
