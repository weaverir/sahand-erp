import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { CUSTOMER_VIEW, CustomerDirectoryError, customerPermissionScopes, intersectCustomerScopes, customerAccessWhere, combineCustomerWhere, type CustomerScope } from "./customer-directory-policy";
import { validCustomerId, ORDER_VIEW } from "./customer-profile-policy";
import { OPPORTUNITY_VIEW, OPPORTUNITY_CREATE, OPPORTUNITY_UPDATE, OPPORTUNITY_STAGES, PAGE_SIZE, parseOpportunity, assertOpportunityChange, isClosed, type parseOpportunityQuery } from "./customer-opportunity-policy";
const fail = (message: string, status = 403): never => { throw new CustomerDirectoryError(message, status); };
const readConfig = { isolationLevel: "RepeatableRead" as const, timeout: 20000 };
const writeConfig = { isolationLevel: "Serializable" as const, timeout: 30000 };
async function grant(tx: Prisma.TransactionClient, actor: string, permission: string) { return customerPermissionScopes(await checkPermission({ userId: actor, permission }, tx)); }
async function scopes(tx: Prisma.TransactionClient, actor: string, permission = OPPORTUNITY_VIEW) {
  const view = intersectCustomerScopes(await grant(tx, actor, CUSTOMER_VIEW), await grant(tx, actor, OPPORTUNITY_VIEW));
  return permission === OPPORTUNITY_VIEW ? view : intersectCustomerScopes(view, await grant(tx, actor, permission));
}
function access(actor: string, scope: CustomerScope[]): Prisma.CustomerCrmOpportunityWhereInput {
  if (!scope.length) return fail("مجوز فرصت فروش در محدوده مشتریان شما وجود ندارد.");
  const where = customerAccessWhere(actor, scope);
  return where ? { customer: { is: where as Prisma.CustomerWhereInput } } : {};
}
function customerWhere(actor: string, scope: CustomerScope[], id: string) {
  if (!scope.length) return fail("مجوز فرصت فروش در محدوده مشتریان شما وجود ندارد.");
  return combineCustomerWhere({ id }, customerAccessWhere(actor, scope)) as Prisma.CustomerWhereInput;
}
const select = { id: true, title: true, notes: true, estimatedAmount: true, probability: true, expectedOn: true, stage: true, closureReason: true, closedAt: true, version: true, customerId: true, updatedAt: true, customer: { select: { id: true, name: true, code: true, isActive: true } }, createdBy: { select: { fullName: true } } } satisfies Prisma.CustomerCrmOpportunitySelect;
export async function readOpportunityBoard(actor: string, query: ReturnType<typeof parseOpportunityQuery>, customerId?: string) {
  return prisma.$transaction(async tx => {
    const view = await scopes(tx, actor);
    const base = access(actor, view);
    const customer = customerId ? await tx.customer.findFirst({ where: customerWhere(actor, view, validCustomerId(customerId)), select: { id: true, name: true, code: true, isActive: true } }) : null;
    if (customerId && !customer) return fail("مشتری قابل مشاهده نیست.", 404);
    const baseWhere: Prisma.CustomerCrmOpportunityWhereInput = { AND: [base, ...(customerId ? [{ customerId }] : [])] };
    const where: Prisma.CustomerCrmOpportunityWhereInput = { AND: [baseWhere, ...(query.stage === "ALL" ? [] : [{ stage: query.stage }]), ...(query.q ? [{ OR: [{ title: { contains: query.q, mode: "insensitive" as const } }, { customer: { is: { name: { contains: query.q, mode: "insensitive" as const } } } }] }] : [])] };
    const count = await tx.customerCrmOpportunity.count({ where });
    const pageCount = Math.max(1, Math.ceil(count / PAGE_SIZE)), page = Math.min(query.page, pageCount);
    const rows = await tx.customerCrmOpportunity.findMany({ where, select, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE });
    const groups = await tx.customerCrmOpportunity.groupBy({ by: ["stage", "probability"], where: baseWhere, _count: { _all: true }, _sum: { estimatedAmount: true } });
    const stages = OPPORTUNITY_STAGES.map(stage => {
      const entries = groups.filter(g => g.stage === stage);
      return { stage, count: entries.reduce((a,g) => a + g._count._all, 0), amount: entries.reduce((a,g) => a + BigInt(g._sum.estimatedAmount?.toFixed(0) ?? "0"), BigInt(0)), weighted: entries.reduce((a,g) => a + BigInt(g._sum.estimatedAmount?.toFixed(0) ?? "0") * BigInt(g.probability), BigInt(0)) };
    });
    const editScope = await scopes(tx, actor, OPPORTUNITY_UPDATE);
    const editable = editScope.length && rows.length ? await tx.customerCrmOpportunity.findMany({ where: { AND: [access(actor, editScope), { id: { in: rows.map(row => row.id) } }, { stage: { notIn: ["WON", "LOST"] } }, { customer: { is: { isActive: true } } }] }, select: { id: true } }) : [];
    const editableIds = new Set(editable.map(row => row.id));
    const orders = rows.length && (await grant(tx, actor, ORDER_VIEW)).includes("ALL") ? await tx.salesOrder.findMany({ where: { crmOpportunity: { is: { id: { in: rows.map(row => row.id) } } } }, select: { orderNumber: true, status: true, crmOpportunity: { select: { id: true } } } }) : [];
    const linkedOrders = new Map(orders.flatMap(order => order.crmOpportunity ? [[order.crmOpportunity.id, { number: order.orderNumber, status: order.status }] as const] : []));
    const createScope = customer ? await scopes(tx, actor, OPPORTUNITY_CREATE) : [];
    const canCreate = Boolean(customer?.isActive && createScope.length && await tx.customer.findFirst({ where: customerWhere(actor, createScope, customer.id), select: { id: true } }));
    return { customer, rows: rows.map(row => ({ ...row, canEdit: editableIds.has(row.id), linkedOrder: linkedOrders.get(row.id) ?? null })), stages, count, page, pageCount, canCreate };
  }, readConfig);
}
export async function readOpportunityEditor(actor: string, customerId: string, id: string) {
  return prisma.$transaction(async tx => {
    const update = await scopes(tx, actor, OPPORTUNITY_UPDATE);
    const row = await tx.customerCrmOpportunity.findFirst({ where: { AND: [access(actor, update), { id: validCustomerId(id), customerId: validCustomerId(customerId) }] }, select });
    if (!row) return fail("فرصت قابل ویرایش نیست.", 404);
    if (!row.customer.isActive || isClosed(row.stage)) return fail("فرصت بسته یا مشتری غیرفعال است.", 409);
    return { row, canLink: (await grant(tx, actor, ORDER_VIEW)).includes("ALL") };
  }, readConfig);
}
export async function saveOpportunity(actor: string, customerId: string, id: string | null, raw: Record<string, unknown>) {
  const input = parseOpportunity(raw, id ? "update" : "create");
  const cid = validCustomerId(customerId);
  if (id) validCustomerId(id);
  const { reason, orderNumber } = input;
  const fields = {
    title: input.title,
    notes: input.notes,
    estimatedAmount: input.estimatedAmount,
    probability: input.probability,
    expectedOn: input.expectedOn,
    stage: input.stage,
  };
  try { return await prisma.$transaction(async tx => {
    const scope = await scopes(tx, actor, id ? OPPORTUNITY_UPDATE : OPPORTUNITY_CREATE);
    const customer = await tx.customer.findFirst({ where: customerWhere(actor, scope, cid), select: { id: true, isActive: true } });
    if (!customer) return fail("مشتری قابل دسترسی نیست.", 404);
    if (!customer.isActive) return fail("مشتری غیرفعال است.", 409);
    if (!id) {
      const row = await tx.customerCrmOpportunity.create({ data: { ...fields, customerId: cid, createdById: actor }, select: { id: true } });
      await tx.auditLog.create({ data: { actorUserId: actor, action: "CRM_OPPORTUNITY_CREATE", entityType: "CustomerCrmOpportunity", entityId: row.id, details: { customerId: cid, stage: fields.stage, amount: fields.estimatedAmount } } });
      return row;
    }
    const where = { AND: [access(actor, scope), { id, customerId: cid }] } satisfies Prisma.CustomerCrmOpportunityWhereInput;
    const current = await tx.customerCrmOpportunity.findFirst({ where, select: { stage: true, version: true } });
    if (!current) return fail("فرصت قابل دسترسی نیست.", 404);
    assertOpportunityChange(current, input);
    let salesOrderId: string | null = null;
    if (orderNumber) {
      if (!(await grant(tx, actor, ORDER_VIEW)).includes("ALL")) return fail("مجوز سراسری مشاهده سفارش لازم است.");
      const order = await tx.salesOrder.findFirst({ where: { customerId: cid, orderNumber, currencyCode: "IRR", status: { notIn: ["DRAFT", "CANCELLED"] } }, select: { id: true } });
      if (!order) return fail("سفارش معتبر ریالی برای این مشتری یافت نشد.", 404);
      salesOrderId = order.id;
    }
    const closed = isClosed(fields.stage);
    const changed = await tx.customerCrmOpportunity.updateMany({ where: { AND: [where, { version: current.version, stage: current.stage }] }, data: { ...fields, version: { increment: 1 }, salesOrderId, closureReason: closed ? reason : null, closedAt: closed ? new Date() : null } });
    if (changed.count !== 1) return fail("فرصت هم‌زمان تغییر کرده است.", 409);
    await tx.auditLog.create({ data: { actorUserId: actor, action: "CRM_OPPORTUNITY_UPDATE", entityType: "CustomerCrmOpportunity", entityId: id, details: { customerId: cid, fromStage: current.stage, toStage: fields.stage, reason, amount: fields.estimatedAmount, version: current.version + 1, salesOrderId } } });
    return { id };
  }, writeConfig); } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    if (code === "P2002" || code === "P2003" || code === "P2034") return fail("تداخل ثبت یا سفارش قبلاً متصل شده است؛ دوباره بررسی کنید.", 409);
    throw error;
  }
}
export async function canViewCustomerOpportunities(actor: string, id: string) {
  return prisma.$transaction(async tx => {
    const view = await scopes(tx, actor);
    return view.length > 0 && Boolean(await tx.customer.findFirst({ where: customerWhere(actor, view, validCustomerId(id)), select: { id: true } }));
  }, readConfig);
}
