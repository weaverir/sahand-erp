import ProductionWorkspace from "@/components/orders/production-workspace";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";

export default async function WarehousePage() {
  const user = await requirePagePermission("warehouse.stock.view");
  const permission = await checkPermission({ userId: user.id, permission: "warehouse.stock.view" });
  const globalView = permission.allowed && permission.scopes.includes(DataScope.ALL);
  const receiptPermission = await checkPermission({ userId: user.id, permission: "warehouse.goods_receipt.view" });
  const canViewReceipts = receiptPermission.allowed && receiptPermission.scopes.includes(DataScope.ALL);
  const supplierPermission = await checkPermission({ userId: user.id, permission: "warehouse.goods_receipt.create" });
  const canManageSuppliers = supplierPermission.allowed && supplierPermission.scopes.includes(DataScope.ALL);
  const productionPermission = await checkPermission({ userId: user.id, permission: "production.work_order.view" });
  const canPlanIssues = globalView && productionPermission.allowed && productionPermission.scopes.includes(DataScope.ALL);
  const [itemPermission, countPermission, requestPermission, orderPermission] = await Promise.all([
    checkPermission({ userId: user.id, permission: "items.items.view" }),
    checkPermission({ userId: user.id, permission: "warehouse.stock_count.view" }),
    checkPermission({ userId: user.id, permission: "warehouse.purchase_request.view" }),
    checkPermission({ userId: user.id, permission: "warehouse.purchase_order.view" }),
  ]);
  const globalGrant = (g: typeof itemPermission) => g.allowed && g.scopes.includes(DataScope.ALL);
  const salesPermission = await checkPermission({ userId: user.id, permission: "sales.sales_order.view" });
  const packingPermission = await checkPermission({ userId: user.id, permission: "warehouse.packing.view" });
  const canTrace = globalView && globalGrant(itemPermission);
  const issuePermission = await checkPermission({ userId: user.id, permission: "warehouse.goods_issue.view" });
  const finishedGrants = await Promise.all(["production.finished_receipt.receive", "production.finished_receipt.quality"].map(permission => checkPermission({ userId: user.id, permission })));
  const canReceiveFinished = canTrace && canPlanIssues && finishedGrants.some(globalGrant);
  const canCount = canTrace && globalGrant(countPermission);
  const canRequest = canTrace && globalGrant(requestPermission);
  const canOrder = canRequest && globalGrant(orderPermission);
  return (
    <ProductionWorkspace
      mode="warehouse"
      cards={[
        ...(canReceiveFinished ? [{ title: "دریافت محصول نهایی از تولید", description: "اسکن QR اصلی پک، شمارش و دریافت به قرنطینه؛ سپس کنترل کیفیت مستقل.", href: "/production/finished-receipts" }] : []),
        ...(canTrace && canPlanIssues && !permission.isSystemAdmin && !itemPermission.isSystemAdmin && !productionPermission.isSystemAdmin ? [{ title: "تأمین پیشگیرانه مواد", description: "پیش‌بینی کسری و زمان اقدام؛ بدون ثبت خرید.", href: "/warehouse/production-supply/preventive" }] : []),
        ...(canTrace && canPlanIssues && globalGrant(salesPermission) && globalGrant(packingPermission) ? [{ title: "بسته‌بندی سفارش", description: "رزرو تکمیلی، چاپ QR و تأیید مستقل شمارش؛ بدون خروج موجودی.", href: "/warehouse/packing-manifests", label: "ثبت و مشاهده" }] : []),
        ...(canTrace && canPlanIssues && globalGrant(salesPermission) ? [{ title: "پیش‌بررسی بسته‌بندی سفارش", description: "بررسی رزرو و محصول دریافتی تأییدشده همان سفارش؛ بدون خروج موجودی.", href: "/warehouse/packing-readiness", label: "بررسی پوشش" }] : []),
        ...(canCount ? [{ title: "انبارگردانی و شمارش فیزیکی", description: "ثبت شمارش بچ در محل، بررسی مستقل مغایرت؛ بدون تعدیل موجودی.", href: "/warehouse/stock-counts", label: "مدیریت شمارش" }] : []),
        ...(canTrace && globalGrant(issuePermission) ? [{ title: "فیش خروج عمومی", description: "اسکن نوع کالا، ثبت پیش‌نویس و خروج اقلام آزاد شمارشی پس از تأیید مستقل.", href: "/warehouse/issue-slips", label: "فیش خروج" }] : []),
        ...(canTrace ? [{ title: "QR و برچسب نوع کالا", description: "چاپ شناسه ثابت کالا و شناسایی با اسکن، مستقل از بچ و کیت تولید؛ بدون تغییر موجودی.", href: "/warehouse/item-labels", label: "برچسب کالا" }] : []),
        ...(canTrace ? [{ title: "ردیابی بچ و تطبیق موجودی", description: "تطبیق مانده دفتری و گردش بچ در هر محل.", href: "/warehouse/batch-trace", label: "ردیابی بچ" }] : []),
        ...(canRequest ? [{ title: "درخواست تأمین کسری تولید", description: "درخواست خودکار، مانده رزرو، خریدهای در جریان، خاتمه مستند چرخه خرید و خرید مجدد کسری.", href: "/warehouse/production-supply", label: "کارتابل تأمین" }] : []),
        ...(canRequest ? [{ title: "درخواست خرید", description: "ثبت درخواست مستقل یا مرتبط با تولید؛ کنترل کسری جاری قبل از تأیید خرید مرتبط.", href: "/warehouse/purchase-requests", label: "درخواست‌ها" }] : []),
        ...(canOrder ? [{ title: "سفارش خرید", description: "پیگیری سفارش‌ها و دریافت‌های مرحله‌ای؛ کنترل مجدد کسری هنگام ثبت و تأیید سفارش مرتبط با تولید.", href: "/warehouse/purchase-orders", label: "سفارش‌ها" }] : []),
        {
          title: "موجودی و قابلیت استفاده",
          description: "مانده دفتری، مقدار قابل‌اتکا، مقدار نامطمئن و قرنطینه را تفکیک کن. مقادیر متری فاقد سند اندازه‌گیری قطعی تلقی نمی‌شوند.",
          ...(globalView ? { href: "/warehouse/stock", label: "گزارش واقعی موجودی" } : {}),
        },
        {
          title: "رزروهای فعال",
          description: "میزان و منشأ رزروهای فعلی را مشاهده کن و تعهدات بیشتر از موجودی قابل‌اتکا را شناسایی کن.",
          ...(globalView ? { href: "/warehouse/reservations", label: "مشاهده رزروها" } : {}),
        },
        {
          title: "گردش‌های انبار",
          description: "رسید، حواله، انتقال، مصرف تولید و سایر گردش‌های ثبت‌شده را همراه با وضعیت سند، مرجع و محل مبدأ/مقصد ببین.",
          ...(globalView ? { href: "/warehouse/movements", label: "مشاهده گردش‌ها" } : {}),
        },
        { title: "رسید ورود کالا", description: "ثبت پیش‌نویس و تأیید کنترل‌شده رسید کالا؛ موجودی ابتدا در قرنطینه ثبت می‌شود.", ...(canViewReceipts ? {href:"/warehouse/receipts",label:"ثبت و مشاهده رسیدها"} : {}) },
        { title: "تأمین‌کنندگان", description: "تعریف، ویرایش و غیرفعال‌سازی تأمین‌کنندگان و ثبت اطلاعات تماس؛ قابل انتخاب در فرم رسید انبار.", ...(canManageSuppliers ? { href: "/warehouse/suppliers", label: "مدیریت تأمین‌کنندگان" } : {}) },
        { title: "کنترل کیفیت مواد ورودی", description: "ثبت نتیجه کیفی برای هر بچ رسیدشده؛ انتقال اتمیک موجودی قرنطینه به وضعیت مجاز یا مسدود، بدون جعل اندازه‌گیری متری.", ...(canViewReceipts ? { href: "/warehouse/quality", label: "بررسی بچ‌های ورودی" } : {}) },
        { title: "اندازه‌گیری رول و وزن", description: "ثبت واقعی متراژ و وزن بچ‌های تأییدشده با مدرک ابزار و بازبینی نفر دوم؛ بدون افزایش ساختگی موجودی دفتری.", ...(globalView ? {href:"/warehouse/measurements",label:"ثبت و بررسی اندازه‌گیری"}: {}) },
        { title: "برنامه کیت‌های ۱۰۰تایی", description: "محاسبه مواد هر گروه ۱۰۰ محصول بر اساس BOM دستور ساخت آزادشده؛ بدون تحویل یا صدور QR واقعی.", ...(canPlanIssues ? {href:"/warehouse/issue-plan",label:"بررسی برنامه کیت"} : {}) },
        { title: "حواله و تحویل کیت‌های QRدار", description: "رزرو بچ‌های تأییدشده، تکمیل مواد کیت ناقص، خروج قطعی انبار و تأیید دریافت توسط مسئول شیفت. مواد متری و وزنی فقط با سند اندازه‌گیری تأییدشده و مانده کافی صادر می‌شوند.", ...(canPlanIssues ? {href:"/warehouse/material-kits",label:"ثبت حواله و تحویل QRدار"} : {}) },
        { title: "دریافت مواد برگشتی از خط تولید", description: "اسکن QR، شمارش مستقل مانده مواد و دریافت سنددار به بچ جدید قرنطینه؛ بدون اختلاط با بچ سالم اولیه.", ...(globalView ? {href:"/warehouse/production-returns",label:"دریافت و بررسی برگشت‌ها"} : {}) },
        { title: "مواد مازاد قابل عرضه", description: "نمایش در CRM پس از تعیین سیاست موجودی ایمنی، رزرو تولید و تأیید آزادسازی." },
      ]}
    />
  );
}
