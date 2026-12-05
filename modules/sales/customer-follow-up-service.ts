import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import {
  CUSTOMER_VIEW,
  CustomerDirectoryError,
  customerPermissionScopes,
  intersectCustomerScopes,
  customerAccessWhere,
} from "./customer-directory-policy";
import {
  FOLLOW_UP_VIEW,
  FOLLOW_UP_UPDATE,
  FOLLOW_UP_PAGE_SIZE,
  jalaliMonthRange,
  getTehranTodayIso,
  parseFollowUpCommand,
  followUpTransition,
  type CustomerFollowUpQuery,
} from "./customer-follow-up-policy";

const fail = (message: string, status = 403): never => { throw new CustomerDirectoryError(message, status); };
const readConfig = { isolationLevel: "RepeatableRead" as const, timeout: 20000 };
const writeConfig = { isolationLevel: "Serializable" as const, timeout: 30000 };

type CustomerScope = "ALL" | "OWN" | "ASSIGNED";

async function readableScopes(tx: Prisma.TransactionClient, actor: string): Promise<CustomerScope[]> {
  const customer = customerPermissionScopes(await checkPermission({ userId: actor, permission: CUSTOMER_VIEW }, tx));
  const followUp = customerPermissionScopes(await checkPermission({ userId: actor, permission: FOLLOW_UP_VIEW }, tx));
  const scopes = intersectCustomerScopes(customer, followUp) as CustomerScope[];
  if (!scopes.length) return fail("مجوز مشاهده پیگیری‌ها در محدوده مشتریان شما فعال نیست.");
  return scopes;
}

async function writableScopes(tx: Prisma.TransactionClient, actor: string, readable: CustomerScope[]): Promise<CustomerScope[]> {
  const update = customerPermissionScopes(await checkPermission({ userId: actor, permission: FOLLOW_UP_UPDATE }, tx));
  return intersectCustomerScopes(readable, update) as CustomerScope[];
}

function accessParts(actor: string, scopes: CustomerScope[]) {
  const parts: Record<string, unknown>[] = [];
  if (!scopes.includes("ALL")) parts.push({ assignedToId: actor });
  const customerAccess = customerAccessWhere(actor, scopes);
  if (customerAccess) parts.push({ customer: { is: customerAccess } });
  return parts;
}

function andWhere(parts: Record<string, unknown>[]) {
  return { AND: parts } as Prisma.CustomerCrmFollowUpWhereInput;
}

const rowSelect = {
  id: true,
  title: true,
  notes: true,
  dueOn: true,
  status: true,
  version: true,
  activityId: true,
  assignedToId: true,
  createdAt: true,
  updatedAt: true,
  customer: {
    select: {
      id: true,
      code: true,
      name: true,
      isActive: true,
      crmAssignment: { select: { ownerUserId: true, shares: { select: { userId: true } } } },
    },
  },
  assignedTo: { select: { fullName: true } },
  createdBy: { select: { fullName: true } },
  events: {
    orderBy: [{ version: "desc" as const }, { id: "desc" as const }],
    take: 3,
    select: { id: true, action: true, note: true, fromDueOn: true, toDueOn: true, version: true, createdAt: true, actor: { select: { fullName: true } } },
  },
} satisfies Prisma.CustomerCrmFollowUpSelect;

type CustomerFollowUpRow = Prisma.CustomerCrmFollowUpGetPayload<{ select: typeof rowSelect }>;

function canUpdateRow(actor: string, scopes: CustomerScope[], row: CustomerFollowUpRow) {
  if (!scopes.length) return false;
  if (scopes.includes("ALL")) return true;
  if (row.assignedToId !== actor) return false;
  const assignment = row.customer.crmAssignment;
  return (scopes.includes("OWN") && assignment?.ownerUserId === actor)
    || (scopes.includes("ASSIGNED") && Boolean(assignment?.shares.some((share) => share.userId === actor)));
}

export async function readCustomerFollowUps(actor: string, query: CustomerFollowUpQuery) {
  const month = jalaliMonthRange(query.year, query.month);
  return prisma.$transaction(async (tx) => {
    const scopes = await readableScopes(tx, actor);
    const updateScopes = await writableScopes(tx, actor, scopes);
    const baseParts = accessParts(actor, scopes);
    const monthParts = [...baseParts, { dueOn: { gte: month.start, lt: month.end } }];
    const calendarParts = [...monthParts];
    if (query.status !== "ALL") calendarParts.push({ status: query.status });
    const filteredParts = [...calendarParts];
    if (query.day) {
      const dayStart = new Date(`${query.day}T00:00:00.000Z`);
      const dayEnd = new Date(dayStart.getTime() + 86_400_000);
      filteredParts.push({ dueOn: { gte: dayStart, lt: dayEnd } });
    }
    const filteredWhere = andWhere(filteredParts);
    const count = await tx.customerCrmFollowUp.count({ where: filteredWhere });
    const pageCount = Math.max(1, Math.ceil(count / FOLLOW_UP_PAGE_SIZE));
    const page = Math.min(query.page, pageCount);
    const rows = await tx.customerCrmFollowUp.findMany({
      where: filteredWhere,
      select: rowSelect,
      orderBy: [{ dueOn: "asc" }, { createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * FOLLOW_UP_PAGE_SIZE,
      take: FOLLOW_UP_PAGE_SIZE,
    });
    const dayCounts = await tx.customerCrmFollowUp.groupBy({
      by: ["dueOn"],
      where: andWhere(calendarParts),
      orderBy: { dueOn: "asc" },
      _count: { _all: true },
    });
    const todayIso = getTehranTodayIso();
    const today = new Date(`${todayIso}T00:00:00.000Z`);
    const tomorrow = new Date(today.getTime() + 86_400_000);
    const weekEnd = new Date(today.getTime() + 8 * 86_400_000);
    const [overdue, todayCount, upcoming, completed] = await Promise.all([
      tx.customerCrmFollowUp.count({ where: andWhere([...baseParts, { status: "OPEN" }, { dueOn: { lt: today } }]) }),
      tx.customerCrmFollowUp.count({ where: andWhere([...baseParts, { status: "OPEN" }, { dueOn: { gte: today, lt: tomorrow } }]) }),
      tx.customerCrmFollowUp.count({ where: andWhere([...baseParts, { status: "OPEN" }, { dueOn: { gte: tomorrow, lt: weekEnd } }]) }),
      tx.customerCrmFollowUp.count({ where: andWhere([...baseParts, { status: "COMPLETED" }, { dueOn: { gte: month.start, lt: month.end } }]) }),
    ]);
    return {
      month: { year: month.year, month: month.month, label: month.label, days: month.days, startWeekday: month.startWeekday },
      query: { ...query, page },
      count,
      page,
      pageCount,
      dayCounts: dayCounts.map((row) => ({ day: row.dueOn.toISOString().slice(0, 10), count: row._count._all })),
      summary: { overdue, today: todayCount, upcoming, completed },
      rows: rows.map((row) => ({ ...row, canUpdate: canUpdateRow(actor, updateScopes, row) })),
    };
  }, readConfig);
}

export async function updateCustomerFollowUp(actor: string, rawId: string, raw: Record<string, unknown>) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(rawId)) return fail("شناسه پیگیری نامعتبر است.", 400);
  const command = parseFollowUpCommand(raw);
  try {
    return await prisma.$transaction(async (tx) => {
      const scopes = await readableScopes(tx, actor);
      const updateScopes = await writableScopes(tx, actor, scopes);
      if (!updateScopes.length) return fail("مجوز تغییر پیگیری در محدوده مجاز شما فعال نیست.");
      const parts = [...accessParts(actor, updateScopes), { id: rawId }];
      const current = await tx.customerCrmFollowUp.findFirst({
        where: andWhere(parts),
        select: { id: true, customerId: true, assignedToId: true, status: true, version: true, dueOn: true, customer: { select: { isActive: true } } },
      });
      if (!current) return fail("پیگیری پیدا نشد یا در محدوده دسترسی شما نیست.", 404);
      if (command.action === "RESCHEDULE" && !current.customer.isActive) return fail("تغییر موعد پیگیری مشتری غیرفعال مجاز نیست.", 409);
      const transition = followUpTransition(current, command, actor);
      const changed = await tx.customerCrmFollowUp.updateMany({
        where: andWhere([...parts, { version: command.expectedVersion }, { status: "OPEN" }]),
        data: {
          status: transition.status,
          dueOn: transition.dueOn,
          completedAt: transition.completedAt,
          completedById: transition.completedById,
          version: transition.version,
        },
      });
      if (changed.count !== 1) return fail("پیگیری هم‌زمان تغییر کرده است؛ صفحه را تازه‌سازی کنید.", 409);
      await tx.customerCrmFollowUpEvent.create({ data: {
        followUpId: current.id,
        actorUserId: actor,
        action: transition.action,
        fromDueOn: transition.fromDueOn,
        toDueOn: transition.dueOn,
        note: transition.note,
        version: transition.version,
      } });
      await tx.auditLog.create({ data: {
        actorUserId: actor,
        action: `CUSTOMER_CRM_FOLLOWUP_${transition.action}`,
        entityType: "CustomerCrmFollowUp",
        entityId: current.id,
        details: { customerId: current.customerId, dueOn: transition.dueOn.toISOString().slice(0, 10), version: transition.version },
      } });
      return { id: current.id, customerId: current.customerId, status: transition.status, version: transition.version };
    }, writeConfig);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    if (code === "P2002" || code === "P2003" || code === "P2034") return fail("پیگیری هم‌زمان تغییر کرده است؛ دوباره تلاش کنید.", 409);
    throw error;
  }
}
