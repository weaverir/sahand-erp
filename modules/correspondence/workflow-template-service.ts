import "server-only";
import { prisma } from "@/libs/prisma";
import { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { WORKFLOW_VIEW, WORKFLOW_EDIT, WORKFLOW_PUBLISH, MAX_TEMPLATES, MAX_VERSIONS, WorkflowTemplateError, parseWorkflowDefinition, fixedAssignmentIds, conditionUnitIds, assertPublishable, type WorkflowCommand } from "./workflow-template-policy";

const active = (now: Date) => ({ status: "ACTIVE" as const, startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }], user: { isActive: true, accessLevel: "ERP" as const } });
async function hasGrant(tx: Prisma.TransactionClient, userId: string, permission: string) {
  const registered = await tx.permission.findFirst({ where: { key: permission, module: { isActive: true } }, select: { id: true } });
  if (!registered) return false;
  const grant = await checkPermission({ userId, permission }, tx);
  return grant.allowed && !grant.isSystemAdmin && grant.scopes.includes("ALL");
}
export async function requireGrant(tx: Prisma.TransactionClient, userId: string, permission: string) {
  if (!await hasGrant(tx, userId, permission)) throw new WorkflowTemplateError("مجوز سراسری این عملیات را ندارید.", 403);
}
const templateSelect = { id: true, name: true, definition: true, revision: true, publishedVersion: true, updatedAt: true } as const;
export async function listWorkflowTemplates(userId: string, templateId?: string) {
  return prisma.$transaction(async tx => {
    await requireGrant(tx, userId, WORKFLOW_VIEW);
    if (templateId) {
      const template = await tx.correspondenceWorkflowTemplate.findUnique({ where: { id: templateId }, select: templateSelect });
      if (!template) throw new WorkflowTemplateError("الگو یافت نشد.", 404);
      const versions = await tx.correspondenceWorkflowVersion.findMany({ where: { templateId }, orderBy: { version: "desc" }, take: MAX_VERSIONS + 1, select: { version: true, name: true, definition: true, publishedAt: true } });
      if (versions.length > MAX_VERSIONS) throw new WorkflowTemplateError("تعداد نسخه‌ها بیش از ظرفیت است.", 409);
      return { template, versions };
    }
    const [canEdit, canPublish] = await Promise.all([hasGrant(tx, userId, WORKFLOW_EDIT), hasGrant(tx, userId, WORKFLOW_PUBLISH)]);
    const templates = await tx.correspondenceWorkflowTemplate.findMany({ orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: MAX_TEMPLATES + 1, select: templateSelect });
    const assignments = await tx.employeeAssignment.findMany({ where: active(new Date()), orderBy: [{ organizationUnit: { name: "asc" } }, { id: "asc" }], take: 2001, select: { id: true, responsibilityTitle: true, user: { select: { fullName: true } }, organizationUnit: { select: { name: true } } } });
    const units = await tx.organizationUnit.findMany({where:{status:"ACTIVE"},orderBy:[{name:"asc"},{id:"asc"}],take:2001,select:{id:true,name:true,code:true}});
    if (templates.length > MAX_TEMPLATES || assignments.length > 2000 || units.length > 2000) throw new WorkflowTemplateError("تعداد الگوها یا انتصاب‌ها بیش از ظرفیت است.", 409);
    return { templates, assignments, units, canEdit, canPublish };
  }, { isolationLevel: "RepeatableRead" });
}
export async function writeWorkflowTemplate(userId: string, command: WorkflowCommand) {
  return prisma.$transaction(async tx => {
    await requireGrant(tx, userId, WORKFLOW_VIEW);
    await requireGrant(tx, userId, command.kind === "PUBLISH" ? WORKFLOW_PUBLISH : WORKFLOW_EDIT);
    const before = command.kind === "CREATE" ? null : await tx.correspondenceWorkflowTemplate.findUnique({ where: { id: command.id }, select: templateSelect });
    if (command.kind !== "CREATE" && (!before || before.revision !== command.expectedRevision)) throw new WorkflowTemplateError("الگو تغییر کرده یا موجود نیست؛ دوباره دریافت کنید.", 409);
    const definition = parseWorkflowDefinition(command.kind === "PUBLISH" ? before!.definition : command.definition);
    const unitIds = conditionUnitIds(definition);
    if (unitIds.length) {
      const units=await tx.organizationUnit.findMany({where:{id:{in:unitIds},status:"ACTIVE"},select:{id:true}});
      if (units.length!==unitIds.length) throw new WorkflowTemplateError("واحد شرط گردش نامعتبر یا غیرفعال است.",409);
    }
    const ids = fixedAssignmentIds(definition);
    const assignments = ids.length ? await tx.employeeAssignment.findMany({ where: { id: { in: ids }, ...active(new Date()) }, select: { id: true, userId: true } }) : [];
    if (assignments.length !== ids.length) throw new WorkflowTemplateError("گیرنده ثابت نامعتبر یا غیرفعال است.", 409);
    const name = command.kind === "PUBLISH" ? before!.name : command.name;
    if (command.kind === "PUBLISH") {
      assertPublishable(definition, new Map(assignments.map(a => [a.id, a.userId])));
      if (before!.publishedVersion >= MAX_VERSIONS) throw new WorkflowTemplateError("سقف نسخه‌های منتشرشده این الگو پر شده است.", 409);
      if (before!.publishedVersion > 0) {
        const last = await tx.correspondenceWorkflowVersion.findUnique({ where: { templateId_version: { templateId: before!.id, version: before!.publishedVersion } }, select: { name: true, definition: true } });
        if (!last) throw new WorkflowTemplateError("تاریخچه انتشار نامعتبر است.", 409);
        if (last.name === name && JSON.stringify(parseWorkflowDefinition(last.definition)) === JSON.stringify(definition)) throw new WorkflowTemplateError("این نسخه بدون تغییر قبلاً منتشر شده است.", 409);
      }
    }
    let id: string;
    if (command.kind === "CREATE") {
      if (await tx.correspondenceWorkflowTemplate.count() >= MAX_TEMPLATES) throw new WorkflowTemplateError("سقف تعداد الگوها پر شده است.", 409);
      const created = await tx.correspondenceWorkflowTemplate.create({ data: { name, definition, createdByUserId: userId, updatedByUserId: userId }, select: { id: true } });
      id = created.id;
    } else {
      id = command.id;
      const updated = await tx.correspondenceWorkflowTemplate.updateMany({ where: { id, revision: command.expectedRevision }, data: { name, definition, updatedByUserId: userId, revision: { increment: 1 }, ...(command.kind === "PUBLISH" ? { publishedVersion: { increment: 1 } } : {}) } });
      if (updated.count !== 1) throw new WorkflowTemplateError("الگو هم‌زمان تغییر کرده است.", 409);
      if (command.kind === "PUBLISH") await tx.correspondenceWorkflowVersion.create({ data: { templateId: id, version: before!.publishedVersion + 1, name, definition, publishedByUserId: userId } });
    }
    const after = await tx.correspondenceWorkflowTemplate.findUniqueOrThrow({ where: { id }, select: templateSelect });
    await tx.organizationAuditLog.create({ data: { actorUserId: userId, entityType: "CorrespondenceWorkflowTemplate", entityId: id, action: `WORKFLOW_${command.kind}`, beforeData: before ? { name: before.name, definition: parseWorkflowDefinition(before.definition), revision: before.revision, publishedVersion: before.publishedVersion } : Prisma.JsonNull, afterData: { name, definition, revision: after.revision, publishedVersion: after.publishedVersion } } });
    return after;
  }, { isolationLevel: "Serializable" });
}
