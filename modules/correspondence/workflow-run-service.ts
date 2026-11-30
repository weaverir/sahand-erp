import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { WORKFLOW_USE, WORKFLOW_STEP, parseWorkflowSelection, isExecutableDefinition, resolveWorkflowRun, stageRecipients, type WorkflowRun } from "./workflow-run-policy";
import { MAX_TEMPLATES, parseWorkflowDefinition, stageApplies, conditionUnitIds, WorkflowTemplateError } from "./workflow-template-policy";
import { returnPermission } from "./policy";
import { referralDirectory, requireReturnGrant } from "./service";

const active = (now:Date) => ({ status:"ACTIVE" as const,startDate:{lte:now},OR:[{endDate:null},{endDate:{gte:now}}],user:{isActive:true,accessLevel:"ERP" as const} });
export async function availableWorkflowChoices(tx:Prisma.TransactionClient,userId:string,assignmentId:string,now:Date) {
  const sender=await tx.employeeAssignment.findFirst({where:{id:assignmentId,userId,...active(now)},select:{id:true,organizationUnitId:true}});
  if(!sender) throw new WorkflowTemplateError("انتصاب فعال فرستنده معتبر نیست.",403);
  await requireReturnGrant(tx,userId,assignmentId,WORKFLOW_USE);
  const templates=await tx.correspondenceWorkflowTemplate.findMany({where:{publishedVersion:{gt:0}},take:MAX_TEMPLATES+1,select:{id:true,publishedVersion:true},orderBy:{id:"asc"}});
  if(templates.length>MAX_TEMPLATES) throw new WorkflowTemplateError("تعداد الگوها بیش از ظرفیت است.",409);
  if(!templates.length)return [];
  const versions=await tx.correspondenceWorkflowVersion.findMany({where:{OR:templates.map(t=>({templateId:t.id,version:t.publishedVersion}))},select:{templateId:true,version:true,name:true,definition:true},orderBy:{name:"asc"}});
  if(versions.length!==templates.length)throw new WorkflowTemplateError("نسخه منتشرشده نامعتبر است.",409);
  return versions.filter(v=>isExecutableDefinition(v.definition)).map(v=>{const d=parseWorkflowDefinition(v.definition);return {templateId:v.templateId,version:v.version,name:v.name,priority:d.priority,returnMode:d.returnMode,stageCount:d.stages.filter(s=>stageApplies(s,sender.organizationUnitId)).length};});
}
/** Resolve and preflight in the same serializable transaction that creates the letter. */
export async function prepareWorkflowRun(tx:Prisma.TransactionClient,userId:string,senderAssignmentId:string,raw:unknown,now:Date):Promise<WorkflowRun> {
  const selection=parseWorkflowSelection(raw);
  await requireReturnGrant(tx,userId,senderAssignmentId,WORKFLOW_USE);
  const template=await tx.correspondenceWorkflowTemplate.findUnique({where:{id:selection.templateId},select:{publishedVersion:true}});
  if(!template||template.publishedVersion!==selection.version)throw new WorkflowTemplateError("نسخه انتخاب‌شده دیگر آخرین انتشار نیست.",409);
  const published=await tx.correspondenceWorkflowVersion.findUnique({where:{templateId_version:selection},select:{name:true,definition:true}});
  if(!published)throw new WorkflowTemplateError("نسخه منتشرشده یافت نشد.",404);
  const unitIds=conditionUnitIds(parseWorkflowDefinition(published.definition));
  if(unitIds.length){
    const units=await tx.organizationUnit.findMany({where:{id:{in:unitIds},status:"ACTIVE"},select:{id:true}});
    if(units.length!==unitIds.length)throw new WorkflowTemplateError("واحد شرط گردش دیگر فعال نیست؛ نسخه الگو را بررسی کنید.",409);
  }
  const rows=await tx.employeeAssignment.findMany({where:active(now),take:2001,select:{id:true,userId:true,managerAssignmentId:true,organizationUnitId:true,responsibilityTitle:true,user:{select:{fullName:true}},organizationUnit:{select:{name:true}}}});
  const run=resolveWorkflowRun(selection,published.name,published.definition,senderAssignmentId,rows.map(r=>({id:r.id,userId:r.userId,managerAssignmentId:r.managerAssignmentId,organizationUnitId:r.organizationUnitId,active:true,name:r.user.fullName,unit:r.organizationUnit.name,title:r.responsibilityTitle})));
  if(run.senderUserId!==userId)throw new WorkflowTemplateError("هویت فرستنده معتبر نیست.",403);
  let actor={assignmentId:senderAssignmentId,userId};const visited=new Set([userId]);
  for(const [i,stage] of run.stages.entries()){
    const recipients=stageRecipients(stage);
    const firstManager=i===0&&rows.find(r=>r.id===senderAssignmentId)?.managerAssignmentId===stage.assignmentId;
    if(!firstManager){const targets=await referralDirectory(tx,actor.userId,actor.assignmentId,i===0?null:userId,now,visited,i===0);if(recipients.some(p=>!targets.some(r=>r.id===p.assignmentId&&r.userId===p.userId)))throw new WorkflowTemplateError(`مجوز مقصد مرحله ${i+1} کافی نیست.`,403);}
    for(const person of recipients){await requireReturnGrant(tx,person.userId,person.assignmentId,WORKFLOW_STEP);visited.add(person.userId);}
    actor=stage;
  }
  // Parallel recipients respond to the coordinator, never join the main return path.
  const main=run.stages.filter(stage=>!stage.parallelRecipients);
  const last=main[main.length-1];
  const returning=run.returnMode==="DIRECT"?[last]:main;
  const closers=run.returnMode==="DIRECT"?[last]:run.returnMode==="CHAIN"?[main[0]]:main;
  for(const stage of returning)await requireReturnGrant(tx,stage.userId,stage.assignmentId,returnPermission(run.returnMode));
  for(const stage of closers)await requireReturnGrant(tx,stage.userId,stage.assignmentId,"correspondence.close");
  return run;
}
