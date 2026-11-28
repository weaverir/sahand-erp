import "server-only";

import { prisma } from "@/libs/prisma";
import { checkPermission } from "@/modules/permissions/access-control";
import { dashboardDays, personalAttendance, checkedCount } from "./dashboard-insights-policy";
import type { Prisma } from "@/generated/prisma/client";

export type DashboardMetric = { label: string; value: number; description: string };
export type DashboardSection = {
  key: "sales" | "production" | "warehouse" | "packing" | "hr";
  title: string;
  description: string;
  metrics: DashboardMetric[];
  links: { title: string; href: string }[];
};
export type DashboardSeries = { key: string; title: string; description: string; values: number[] };
export type DashboardInsights = {
  labels: string[];
  attendance: ReturnType<typeof personalAttendance>;
  pendingLeave: number;
  personal: DashboardSeries[];
  trends: DashboardSeries[];
};
export type DashboardSummary = {
  checkedAt: string;
  insights?: DashboardInsights;
  sections: DashboardSection[];
  links: { title: string; href: string; description: string }[];
};

const DASHBOARD_VIEW = "dashboard.dashboard.view";
const SALES = "sales.sales_order.view";
const PRODUCTION = "production.work_order.view";
const STOCK = "warehouse.stock.view";
const ITEMS = "items.items.view";
const PURCHASE = "warehouse.purchase_request.view";
const PACKING = "warehouse.packing.view";
const PERSONNEL = "hr.personnel.view";
const ACCOUNTING = "accounting.payroll.view";
const ORGANIZATION = "organization.chart.view";
const keys = [SALES, PRODUCTION, STOCK, ITEMS, PURCHASE, PACKING, PERSONNEL, ACCOUNTING, ORGANIZATION] as const;

function metric(label: string, value: number, description: string): DashboardMetric {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid dashboard count");
  return { label, value, description };
}

/** Private server-side snapshot. Counts are records, never quantities or live sensor readings. */
export async function readDashboardSummary(actor: string, includeInsights = false): Promise<DashboardSummary | null> {
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    // A revocation after the page guard must not expose another module's data.
    const dashboard = await checkPermission({ userId: actor, permission: DASHBOARD_VIEW }, tx);
    if (!dashboard.allowed) return null;
    const checkedAt = new Date().toISOString();
    const grants = await Promise.all(keys.map(async permission => ({
      permission, grant: await checkPermission({ userId: actor, permission }, tx),
    })));
    const allowed = new Set(grants.filter(({ grant }) => grant.allowed).map(({ permission }) => permission));
    const global = new Set(grants.filter(({ grant }) => grant.allowed && grant.scopes.includes("ALL")).map(({ permission }) => permission));
    const sections: DashboardSection[] = [];
    if (global.has(SALES)) {
      const [pending, active, dispatched] = await Promise.all([
        tx.salesProductionReview.count({ where: { stage: "SALES_PENDING", salesOrder: { status: "DRAFT" } } }),
        tx.salesProductionReview.count({ where: { salesOrder: { status: { in: ["CONFIRMED", "IN_PRODUCTION"] } } } }),
        tx.salesProductionReview.count({ where: { salesOrder: { status: "DISPATCHED", warehouseDispatch: { is: { delivery: { status: "POSTED" } } } } } }),
      ]);
      sections.push({ key: "sales", title: "فروش و سفارش‌ها", description: "شمارش سفارش‌های ثبت‌شده در کارتابل فروش در همه تاریخ‌ها.", metrics: [
        metric("در انتظار بررسی فروش", pending, "پیش‌نویس در مرحله بررسی فروش"),
        metric("سفارش‌های باز", active, "تأیید شده یا در تولید"),
        metric("ارسال‌شده از انبار", dispatched, "دارای سند خروج؛ نه تأیید دریافت مشتری"),
      ], links: [{ title: "کارتابل سفارش‌ها", href: "/sales/orders" }] });
    }
    if (global.has(PRODUCTION)) {
      const [released, running, paused, maintenance] = await Promise.all([
        tx.workOrder.count({ where: { status: "RELEASED" } }),
        tx.workOrder.count({ where: { status: "IN_PROGRESS" } }),
        tx.workOrder.count({ where: { status: "PAUSED" } }),
        tx.productionMachine.count({ where: { status: "MAINTENANCE" } }),
      ]);
      sections.push({ key: "production", title: "تولید و تجهیزات", description: "وضعیت ثبت‌شده دستورهای ساخت و دستگاه‌ها؛ نه شمارنده زنده تولید.", metrics: [
        metric("دستور آزادشده", released, "وضعیت RELEASED"),
        metric("دستور در حال اجرا", running, "وضعیت IN_PROGRESS"),
        metric("دستور متوقف", paused, "وضعیت PAUSED"),
        metric("دستگاه در تعمیرات", maintenance, "وضعیت ثبت‌شده MAINTENANCE"),
      ], links: [{ title: "مرکز تولید", href: "/production" }, { title: "دستگاه‌ها", href: "/production/machines" }] });
    }
    if (global.has(STOCK)) {
      const reserved = await tx.stockReservation.count({ where: { isActive: true } });
      const metrics = [metric("ردیف رزرو فعال", reserved, "تعداد رکوردهای رزرو، نه جمع واحدهای کالا")];
      const links = [{ title: "موجودی و قابلیت استفاده", href: "/warehouse/stock" }, { title: "رزروهای انبار", href: "/warehouse/reservations" }];
      if (global.has(ITEMS) && global.has(PURCHASE)) {
        const pending = await tx.warehousePurchaseRequest.count({ where: { status: "PENDING" } });
        metrics.push(metric("درخواست خرید در انتظار", pending, "نیازمند تصمیم؛ نه سفارش خرید قطعی"));
        links.push({ title: "درخواست‌های خرید", href: "/warehouse/purchase-requests" });
      }
      sections.push({ key: "warehouse", title: "انبار و تأمین", description: "تعهدات ثبت‌شده انبار؛ مقادیر متری، وزنی و شمارشی با هم جمع نمی‌شوند.", metrics, links });
    }
    if (([STOCK, ITEMS, SALES, PRODUCTION, PACKING] as const).every(permission => global.has(permission))) {
      const eligible: Prisma.WarehousePackingManifestWhereInput = { status: "DRAFT", salesOrder: { status: { in: ["CONFIRMED", "IN_PRODUCTION"] } } };
      const [unconfirmed, materials, review] = await Promise.all([
        tx.warehousePackingManifest.count({ where: { ...eligible, physicalConfirmation: { is: null }, materialPosting: { is: null } } }),
        tx.warehousePackingManifest.count({ where: { ...eligible, physicalConfirmation: { isNot: null }, materialPosting: { is: null } } }),
        tx.warehousePackingManifest.count({ where: { ...eligible, physicalConfirmation: { isNot: null }, materialPosting: { isNot: null } } }),
      ]);
      sections.push({ key: "packing", title: "بسته‌بندی و خروج", description: "اسناد فعال بر اساس وجود ثبت تأیید و اقلام؛ مجوز خروج یا نتیجه پیش‌بررسی حواله نیست.", metrics: [
        metric("در انتظار تأیید فیزیکی", unconfirmed, "فاقد تأیید و ثبت اقلام"),
        metric("در انتظار ثبت اقلام", materials, "تأیید فیزیکی ثبت شده"),
        metric("دارای ثبت تأیید و اقلام", review, "نیازمند کنترل مجدد حواله پیش از خروج"),
      ], links: [{ title: "مدیریت بسته‌بندی", href: "/warehouse/packing-manifests" }] });
    }
    if (global.has(PERSONNEL)) {
      const [active, onLeave, suspended] = await Promise.all([
        tx.employeeProfile.count({ where: { employmentStatus: "ACTIVE" } }),
        tx.employeeProfile.count({ where: { employmentStatus: "ON_LEAVE" } }),
        tx.employeeProfile.count({ where: { employmentStatus: "SUSPENDED" } }),
      ]);
      sections.push({ key: "hr", title: "منابع انسانی", description: "وضعیت استخدامی پرونده‌ها؛ نه تردد، حضور لحظه‌ای یا مرخصی امروز.", metrics: [
        metric("کارکنان فعال", active, "وضعیت استخدامی فعال"),
        metric("پرونده در وضعیت مرخصی", onLeave, "وضعیت استخدامی ON_LEAVE"),
        metric("پرونده معلق", suspended, "وضعیت استخدامی SUSPENDED"),
      ], links: [{ title: "کارکنان فعلی", href: "/hr/personnel/current" }] });
    }
    // Personal links already exist in the authenticated shell; no new data grants.
    const links: DashboardSummary["links"] = [
      { title: "ترددهای من", href: "/attendance/my", description: "ثبت و مشاهده تردد شخصی" },
      { title: "مرخصی من", href: "/attendance/leave", description: "ثبت و مشاهده درخواست‌های شخصی" },
      { title: "نامه‌نگاری", href: "/correspondence", description: "ورود به کارتابل مکاتبات" },
    ];
    if (allowed.has(SALES)) links.push({ title: "مرکز فروش", href: "/sales", description: "امکانات فروش" });
    if (allowed.has(PRODUCTION) && !global.has(PRODUCTION)) links.push({ title: "مرکز تولید", href: "/production", description: "امکانات تولید در سطح دسترسی شما" });
    if (allowed.has(STOCK)) links.push({ title: "مرکز انبار", href: "/warehouse", description: "امکانات انبار در سطح دسترسی شما" });
    if (allowed.has(ACCOUNTING)) links.push({ title: "مرکز حسابداری", href: "/accounting", description: "امکانات حسابداری موجود؛ اتصال سپیدار هنوز برقرار نیست" });
    if (allowed.has(ORGANIZATION)) links.push({ title: "چارت سازمانی", href: "/organization", description: "مشاهده ساختار سازمانی طبق دسترسی موجود" });
    const insights = includeInsights ? await readInsights(tx, actor, allowed, global, new Date(checkedAt)) : undefined;
    return { checkedAt, sections, links, ...(insights ? { insights } : {}) };
  }, { isolationLevel: "RepeatableRead", timeout: 20000 });
}

/** Same authorized transaction as the aggregate snapshot. No private notes, names, IDs or raw audit data are returned. */
async function readInsights(tx: Prisma.TransactionClient, actor: string, allowed: ReadonlySet<string>, global: ReadonlySet<string>, now: Date): Promise<DashboardInsights> {
  const days = dashboardDays(now);
  const labels = days.map(day => day.label);
  const first = days[0];
  const last = days[6];
  const [records, pendingLeave] = await Promise.all([
    tx.attendanceRecord.findMany({ where: { employeeAssignment: { userId: actor }, workDate: { gte: first.date, lte: last.date } }, take: 101,
      select: { workDate: true, timeZone: true, status: true, requiredMinutes: true, workedMinutes: true, approvedAt: true, approvedByUserId: true } }),
    tx.leaveRequest.count({ where: { employeeUserId: actor, status: { in: ["PENDING", "PARTIALLY_APPROVED"] } } }),
  ]);
  // Ambiguous or excessive history must not become a fabricated work-time series.
  const attendance = personalAttendance(days, records.length > 100 ? [] : records, actor, now);
  const personal: DashboardSeries[] = [];
  const trends: DashboardSeries[] = [];
  const add = async (destination: DashboardSeries[], key: string, title: string, description: string, query: (window: {gte: Date; lt: Date}) => Promise<number>) => {
    const values = await Promise.all(days.map(day => query({gte: day.start, lt: new Date(Math.min(day.end.getTime(), now.getTime()+1))})));
    destination.push({key,title,description,values:values.map(checkedCount)});
  };
  if (global.has(SALES)) {
    await add(trends,"sales-intake","ورود سفارش‌ها","تعداد پرونده‌های ثبت‌شده در کارتابل فروش", createdAt => tx.salesProductionReview.count({where:{createdAt}}));
    await add(personal,"sales-review","بررسی‌های فروش من","آخرین تصمیم ثبت‌شده هر پرونده توسط شما؛ نه کل تاریخچه تصمیم‌ها", salesAt => tx.salesProductionReview.count({where:{salesActorId:actor,salesAt}}));
  }
  if (global.has(PRODUCTION)) {
    await add(trends,"production-complete","دستورهای تکمیل‌شده","تعداد دستورهای ساخت تکمیل‌شده؛ نه تعداد قطعه", actualEndAt => tx.workOrder.count({where:{status:"COMPLETED",actualEndAt}}));
  }
  if (allowed.has(PRODUCTION)) {
    await add(personal,"own-output","خروجی‌های تأییدشده من","تعداد ثبت خروجی ایستگاهی تأییدشده از فعالیت خودتان؛ نه راندمان", verifiedAt => tx.productionStationHandoff.count({where:{status:"VERIFIED",assignment:{operatorUserId:actor},submittedByUserId:actor,acceptedByUserId:actor,verifiedAt}}));
  }
  if ([STOCK, ITEMS, SALES, PRODUCTION, PACKING].every(permission => global.has(permission))) {
    await add(trends,"dispatch","خروج قطعی سفارش‌ها","تعداد حواله‌های قطعی؛ نه تحویل مشتری", postedAt => tx.warehouseOrderDispatch.count({where:{postedAt,delivery:{status:"POSTED"},salesOrder:{status:"DISPATCHED"}}}));
    await add(personal,"own-packing","تأیید بسته‌بندی من","تعداد تأییدهای فیزیکی ثبت‌شده توسط شما (شامل سوابق لغوشده)", verifiedAt => tx.warehousePackingConfirmation.count({where:{verifiedAt,verifiedByUserId:actor}}));
    await add(personal,"own-dispatch","حواله‌های خروج من","تعداد خروج‌های قطعی ثبت‌شده توسط شما", postedAt => tx.warehouseOrderDispatch.count({where:{postedAt,postedByUserId:actor,delivery:{status:"POSTED"},salesOrder:{status:"DISPATCHED"}}}));
  }
  return {labels,attendance,pendingLeave:checkedCount(pendingLeave),personal,trends};
}
