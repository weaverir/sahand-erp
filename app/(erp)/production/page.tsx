import ProductionWorkspace from "@/components/orders/production-workspace";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";

export default async function ProductionPage() {
  const user = await requirePagePermission("production.work_order.view");
  const [itemsAccess, stockAccess, productionAccess, qualityPlanAccess, qualityInspectAccess, performanceAccess] = await Promise.all([
    checkPermission({ userId: user.id, permission: "items.items.view" }),
    checkPermission({ userId: user.id, permission: "warehouse.stock.view" }),
    checkPermission({ userId: user.id, permission: "production.work_order.view" }),
    checkPermission({ userId: user.id, permission: "production.quality.plan.approve" }),
    checkPermission({ userId: user.id, permission: "production.quality.approve" }),
    checkPermission({ userId: user.id, permission: "production.performance.view" }),
  ]);
  const hasGlobalMrpAccess = [itemsAccess, stockAccess, productionAccess].every(
    (access) => access.allowed && access.scopes.includes(DataScope.ALL)
  );
  const finishedAccess = await Promise.all(["production.finished_receipt.request", "production.finished_receipt.receive", "production.finished_receipt.quality"].map(permission => checkPermission({ userId: user.id, permission })));
  const apsAccess = await checkPermission({ userId: user.id, permission: "production.aps.view" });
  const maintenanceAccess = await checkPermission({ userId: user.id, permission: "production.maintenance.view" });
  const telemetryAccess = await checkPermission({ userId: user.id, permission: "production.telemetry.view" });
  const salesReviewAccess = await checkPermission({ userId: user.id, permission: "production.sales_review.view" });
  const targetAccess = await checkPermission({ userId: user.id, permission: "production.performance.target.view" });
  const globalProduction = productionAccess.allowed && productionAccess.scopes.includes(DataScope.ALL);
  const cards = [
    ...(productionAccess.allowed ? [{ title: "اسکن QR پک (اپراتور)", description: "ورود مستقیم به پک با کد QR؛ فقط عملیات و پک مرتبط با حساب شما.", href: "/production/stations/scan" }] : []),
    ...(globalProduction && !productionAccess.isSystemAdmin ? [{ title: "مرکز یکپارچه برنامه‌ریزی (SIPE)", description: "وضعیت برنامه مصوب، عملکرد، مواد، سفارش و ابزارهای برنامه‌ریزی در محدوده مجوزهای سراسری.", href: "/production/aps/center" }] : []),
    ...([productionAccess, targetAccess, performanceAccess].every(a => a.allowed && a.scopes.includes(DataScope.ALL)) ? [{ title: "راندمان هدف روزانه", description: "تحقق هدف روزانه با حضور مصوب HR، توقف و ضایعات منتسب؛ شواهد ناقص بدون امتیاز.", href: "/production/daily-performance" }] : []),
    ...(productionAccess.allowed && productionAccess.scopes.includes(DataScope.ALL) && targetAccess.allowed && targetAccess.scopes.includes(DataScope.ALL) ? [{ title: "اهداف روزانه تولید", description: "هدف نسخه‌دار هر تخصیص اپراتور با مبنای شیفت مصوب منابع انسانی.", href: "/production/daily-targets" }] : []),
    ...(productionAccess.allowed && productionAccess.scopes.includes(DataScope.ALL) && salesReviewAccess.allowed && salesReviewAccess.scopes.includes(DataScope.ALL) ? [{ title: "سفارش‌های ورودی از فروش", description: "کارتابل سفارش فروش (CRM یا ثبت دستی)، پیشنهاد موعد، تخصیص محصول آماده، تأیید تولید و رزرو کامل یا بخشی از مواد کیت‌ها و ثبت خودکار درخواست تأمین کسری در تاریخ شروع پیشنهادی؛ مشاهده خلاصه موعد ثبت‌شده APS و رخدادهای تغییر برنامه برای فروش؛ اعلان خوانده‌نشده در زنگ Shell.", href: "/production/incoming-orders" }] : []),
    ...(productionAccess.allowed && productionAccess.scopes.includes(DataScope.ALL) && telemetryAccess.allowed && telemetryAccess.scopes.includes(DataScope.ALL) ? [{ title: "اتصال و پایش دستگاه‌ها", description: "آخرین داده گزارش‌شده از رابط صنعتی؛ مستقل از وضعیت مصوب تولید و تعمیرات.", href: "/production/device-telemetry" }] : []),
    ...(productionAccess.allowed && productionAccess.scopes.includes(DataScope.ALL) && maintenanceAccess.allowed && maintenanceAccess.scopes.includes(DataScope.ALL) ? [{ title: "تعمیرات و نگهداری دستگاه‌ها (CMMS)", description: "ثبت خرابی و سرویس، توقف تخصیص جدید و آزادسازی مستقل پس از تعمیر.", href: "/production/maintenance" }] : []),
    ...(productionAccess.allowed && productionAccess.scopes.includes(DataScope.ALL) && apsAccess.allowed && apsAccess.scopes.includes(DataScope.ALL) ? [{ title: "برنامه‌ریزی و نسخه مصوب / اعتبار منابع (APS)", description: "پوشش کامل دستور، برنامه‌ریزی کیت‌های تحویل‌شده و سناریوی مشروط رزرو معتبر (با مجوز موجودی) براساس شیفت و ظرفیت؛ ثبت نسخه مصوب، کسر ظرفیت مصوب و کنترل تخصیص جدید و بررسی اعتبار جاری منابع؛ کنترل مقصد و بازه پذیرش QR؛ بدون تعهد تحویل.", href: "/production/aps" }] : []),
    ...(hasGlobalMrpAccess && finishedAccess.some(a => a.allowed && a.scopes.includes(DataScope.ALL)) ? [{ title: "تحویل محصول نهایی به انبار", description: "اسکن پک، دریافت مستقل و آزادسازی بچ قرنطینه پس از کنترل کیفیت.", href: "/production/finished-receipts" }] : []),
    ...(itemsAccess.allowed
      ? [{ title: "کالاها و BOM", description: "مدیریت مشخصات کالا و ساختار مواد مصرفی محصولات.", href: "/items" }]
      : []),
    ...(hasGlobalMrpAccess
      ? [{ title: "پیش‌نمایش نیاز مواد (MRP)", description: "محاسبه آزمایشی نیاز مواد برای یک مقدار تولید؛ بدون رزرو موجودی.", href: "/production/mrp", label: "ورود به پیش‌نمایش" }]
      : []),
    ...(hasGlobalMrpAccess ? [{ title: "مغایرت مواد و BOM", description: "مقایسه مرجع BOM، مصرف امضاشده، پرت و مانده هر پک به تفکیک ایستگاه و بچ؛ فقط خواندنی.", href: "/production/material-variance" }] : []),
    ...(productionAccess.allowed && productionAccess.scopes.includes(DataScope.ALL) && performanceAccess.allowed && performanceAccess.scopes.includes(DataScope.ALL) ? [{ title: "راندمان اپراتورها", description: "تحقق نرخ مصوب، شواهد کیفیت و توقفات؛ مقایسه توصیفی هم‌مبنا، بدون تصمیم انضباطی.", href: "/production/operator-performance" }] : []),
    ...(globalProduction ? [{ title: "داشبورد پایش تولید", description: "نمای تجمیعی شواهد تأییدشده دستگاه، ضایعات و مانده مواد؛ بدون رتبه‌بندی فردی.", href: "/production/overview" }] : []),
    ...(globalProduction ? [{ title: "دستگاه‌های تولید", description: "تعریف دستگاه‌ها، مرکز کاری و وضعیت تعمیرات.", href: "/production/machines" }] : []),
    ...(productionAccess.allowed && productionAccess.scopes.includes(DataScope.ALL) ? [{ title: "تخصیص هوشمند اپراتور و دستگاه", description: "صلاحیت عملیات، ظرفیت هم‌زمان، پیشنهاد و تخصیص با کنترل شیفت و تردد.", href: "/production/shifts/planning" }] : []),
    ...(globalProduction ? [{ title: "اپراتور دستگاه و خرابی شیفت", description: "تخصیص اعضای شیفت تأییدشده و ثبت توقف غیرمنتسب به اپراتور.", href: "/production/shifts" }] : []),
    ...(globalProduction ? [{ title: "تعریف فرآیند تولید محصول", description: "نسخه‌بندی و تأیید مستقل ترتیب ایستگاه‌ها، واحدهای ورودی و خروجی و تبدیل دقیق انتقال.", href: "/production/routings" }] : []),
    ...(globalProduction ? [{ title: "گردش QR بین ایستگاه‌ها", description: "تحویل مواد و تأیید اپراتور با کنترل برنامه مصوب APS در صورت وجود؛ گزارش سالم و ضایعات و تأیید مسئول شیفت.", href: "/production/stations" }] : []),
    ...(globalProduction ? [{ title: "مصرف مواد و مغایرت ایستگاه", description: "ثبت مصرف و پرت واقعی کیت، شمارش مانده و تأیید دوطرفه با گزارش عملکرد توصیفی.", href: "/production/consumption" }] : []),
    ...(productionAccess.scopes.includes(DataScope.ALL) && [qualityPlanAccess, qualityInspectAccess].some(a => a.allowed && a.scopes.includes(DataScope.ALL)) ? [{ title: "کنترل کیفیت مستقل تولید", description: "طرح بازرسی عملیات، ثبت نتیجه مستقل و توقف پک در صورت مردودی.", href: "/production/inspections" }] : []),
    ...(globalProduction ? [{ title: "تحلیل کیفیت و علت ضایعات", description: "ثبت علت احتمالی ضایعات تأییدشده، بازبینی مستقل و مشاهده نرخ توصیفی خروجی با حذف توقف فنی تأییدشده.", href: "/production/quality" }] : []),
    ...(globalProduction ? [{ title: "برگشت مانده مواد به انبار", description: "بعد از تأیید همه ایستگاه‌ها، صدور QR برای مانده قطعی و تحویل مسئول شیفت به انبار.", href: "/production/returns" }] : []),
    ...(globalProduction ? [{ title: "نرخ استاندارد دستگاه و عملیات", description: "تعریف و تصویب مستقل نرخ‌های نسخه‌دار و مقایسه توصیفی خروجی تأییدشده، بدون امتیازدهی یا جریمه.", href: "/production/standards" }] : []),
  ];

  return <ProductionWorkspace cards={cards} />;
}
