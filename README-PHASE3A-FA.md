# Sahand ERP — Phase 3A: پرونده مالی و ثبت شواهد پرداخت
تاریخ 2026-12-03

## مبنا و وضعیت
مرحله 2B در محیط ویندوز: tsc، ESLint و 479/479 تست منتخب موفق. چاپ واقعی هنوز تایید نشده. بسته جدید مبتنی بر نسخه 2B و 99 migration است. مستندات محلی Next.js درباره امنیت Server Actions و اعتبارسنجی/مجوز مجدد خوانده شده‌اند.

## دامنه
- `/accounting/settlements` فهرست 25 تایی پیش‌فاکتورهای SENT جدید و تبدیل‌نشده؛ اعتبار دقیق در صفحه جزئیات `/accounting/settlements/[id]` بررسی می‌شود. بدون نیاز به مجوز گسترده فروش یا حقوق و دستمزد برای مسیر مستقیم.
- پرونده یکتا به Quotation و نسخه updatedAt، digest SHA-256 محتوای اعتبارسنجی‌شده و مبلغ ریالی قطعی آن متصل است. از validator مرحله 2B استفاده می‌شود، نه محاسبه موازی. اولین ثبت پرداخت، پرونده را ایجاد می‌کند. ردیف‌های بعدی با CAS و تراکنش Serializable اضافه می‌شوند. اگر نسخه یا محتوای سند تغییر کند، عملیات مسدود می‌شود.
- واریز بانکی و چک دریافت‌شده (مبلغ صحیح ریالی، بانک، شماره پیگیری یا شناسه چک، تاریخ دریافت؛ برای چک شعبه و سررسید اجباری). تاریخ ورودی میلادی و نمایش تاریخ شمسی؛ تاریخ دریافت نمی‌تواند بعد از روز تهران باشد. تاریخ سررسید گذشته نیز قابل ثبت است. مبلغ‌ها دقیق با BigInt؛ مانده بدون ثبت و جمع واریز و چک جدا هستند. هیچ مبلغی به عنوان وجه وصول‌شده یا تاییدشده اعلام نمی‌شود.
- هر پرونده حداکثر 50 ردیف؛ اضافه‌پرداخت ممنوع؛ شماره پیگیری یا شناسه یکتای چک با ترکیب روش/نام نرمال‌شده بانک/شناسه در DB یکتا است. نام بانک استاندارد وارد شود؛ این کنترل جای استعلام بانکی نیست. برای چک ترجیحاً شناسه یکتای صیادی وارد شود. شماره تکراری مشروع در یک بانک ممکن است نیازمند سیاست دقیق‌تر در آینده باشد.
- ثبت تکراری همان شناسه و اطلاعات و عامل ثبت بدون نوشتن دوباره است. ثبت جدید، نسخه پرونده را افزایش می‌دهد و AuditLog در همان تراکنش ثبت می‌شود. خطای هم‌زمانی یا تکرار به خطای قابل فهم تبدیل می‌شود. ثبت اولیه داده خام بانکی است، نه سند دفتر کل و نه تایید تراکنش بانکی.
- مجوزهای مستقل `accounting.sales_settlement.view` و `accounting.sales_settlement.create`، هر دو ALL. کلیدها در migration/seed ایجاد می‌شوند؛ هیچ RolePermission یا UserPermission خودکار اضافه نمی‌شود. استثنای محدود به همین namespace در access-control باعث می‌شود حتی مدیر فنی سیستم نیازمند مجوز صریح باشد. رفتار بقیه کلیدها تغییر نکرده است. صفحه اصلی حسابداری هنوز مجوز قدیمی payroll.view را حفظ کرده؛ مسیر مستقل در سایدبار به مجوز پرونده مالی وابسته است.
- فیش/سند دریافت، اصلاح/ابطال پرداخت اشتباه، وصول یا برگشت چک، تأیید مالی، اعتبار خرید، مجوز صدور فاکتور، وضعیت مالی در پنل فروش و ثبت حسابداری دوبل در این مرحله نیستند. هیچ تغییر سفارش/تولید/انبار/BOM/MRP/کیت ایجاد نمی‌شود. مسیر قدیمی CRM هنوز نیازمند کنترل اجباری مالی مرحله 4 است. تا مرحله اصلاح/ابطال و تایید، فقط در محیط تست یا با داده مجاز آزمایشی استفاده شود، نه ثبت دریافتی واقعی.

## نصب
سرور را ببندید و از دیتابیس و فایل‌های جایگزینی نسخه پشتیبان تهیه کنید؛ ZIP را با حفظ مسیرها در ریشه پروژه کپی کنید. فقط migration 20261203140000_quotation_settlements باید pending باشد. تعداد migration بعد از این مرحله 100 است. در صورت اختلاف یا خطا توقف کنید. Seed/Reset و نصب پکیج جدید لازم نیست.

```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npx tsc --noEmit
npx eslint 'modules/accounting/quotation-settlement-policy.ts' 'modules/accounting/quotation-settlement-service.ts' 'modules/sales/quotation-document-service.ts' 'modules/permissions/access-control.ts' 'app/(erp)/accounting' 'components/layout/erp-shell.tsx' 'prisma/seed.ts' 'tests/accounting-quotation-settlement.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/accounting-quotation-settlement.test.cjs tests/sales-quotation-document.test.cjs tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs
```

## نتیجه واقعی محیط ساخت
490/490 تست منتخب موفق (479 قبلی + 11 جدید). کنترل strict TypeScript مستقل policy و transpile TS/TSX در تست موفق. در این محیط node_modules پروژه و generated Prisma Client موجود نیستند، بنابراین prisma validate/deploy، tsc کامل و ESLint واقعی، آزمون دیتابیس زنده و مرورگر اجرا نشده‌اند. سرویس‌ها با mock تراکنش آزموده شده‌اند؛ rollback واقعی DB باید در محیط آزمایشی بررسی شود. هیچ اتصال به دیتابیس اصلی ایجاد نشده است.

## آزمون عملی پیشنهادی در محیط آزمایشی
پیش‌فاکتور صادرشده 1,144,000 ریالی انتخاب شود. ثبت 400,000 ریال واریز، چک 500,000 ریالی و چک 244,000 ریالی با شناسه‌های مستقل. مانده صفر اما همچنان در انتظار تعیین تکلیف مالی. ثبت مازاد و شناسه تکراری رد شود. کاربر فقط مشاهده نتواند ثبت کند. حساب مدیر سیستم بدون grant صریح دسترسی نداشته باشد. در دو تب روی یک پرونده، ثبت با نسخه قدیمی رد شود. بررسی کنید هیچ سفارش، سند حسابداری، رزرو یا دستور تولید ایجاد نشده است.

## ادامه
3B: اصلاح/ابطال مستند و کنترل‌شده ثبت اشتباه، تفکیک وصول/برگشت چک و وضعیت مالی، تأیید مستقل حسابداری و نمایش نتیجه به فروش. 4: فاکتور نهایی و قفل اجباری تمام مسیرهای ورود سفارش به تولید پس از تأیید مالی و فروش؛ حفظ سفارش‌های تاریخی. مراحل 5 تا 8 بدون تغییر.
