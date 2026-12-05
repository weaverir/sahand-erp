# مرحله ۵A — درخواست مستقل تولید مازاد برای انبار

پایه تأییدشده: ۴B-2 به همراه Print-TS-Fix، ۱۰۲ Migration، ۵۲۶ تست رگرسیون و ۳۲ تست پس از اصلاح، TypeScript و ESLint موفق در ویندوز. این بسته فقط ثبت و تصمیم مستقل درخواست است؛ **آزادسازی دستور ساخت، رزرو مواد و ورود به APS در ۵B**. از داده آزمایشی استفاده کنید.

## مسیرها و رفتار
- `/sales/stock-requests`: ثبت کد محصول نهایی فعال با واحد PIECE، تعداد صحیح ۱ تا ۲۰۰۰، دلیل و موعد موردنیاز اختیاری (ورودی میلادی، نمایش شمسی). سقف ۲۰۰۰ از سقف آزمایشی ۲۰ کیت ۱۰۰تایی موتور آزادسازی گرفته شده است؛ سقف ۲۰۰ ردیف مواد نیز در بررسی اعمال می‌شود. هیچ سقف یا مکانیزم قبلی تغییر نکرده است.
- `/production/stock-requests`: تأیید یا رد درخواست با دلیل و کنترل نسخه. ثبت‌کننده حق بررسی درخواست خودش را ندارد. تأیید نیازمند محصول فعال، یک BOM مؤثر مصوب، مسیر ساخت مصوب معتبر و امکان محاسبه مواد با موتور فعلی کیت‌ها است. این کنترل مقدماتی است؛ اعتبار استانداردها، تاریخ برنامه و موجودی در ۵B مجدداً بررسی شوند.
- تقاضای تأییدشده فقط منتظر آزادسازی است؛ هیچ SalesOrder، Customer، Quotation، WorkOrder، StockReservation، خرید، QR یا حرکت انبار ساخته نمی‌شود. نتیجه و شواهد BOM/مسیر/تعداد کیت در AuditLog ثبت می‌شود. ثبت تکراری با همان شناسه فقط در صورت انطباق کامل و همان ثبت‌کننده بی‌اثر است. تصمیم نهایی فعلاً قابل ویرایش یا بازگشایی نیست.
- سایدبار هر دو واحد با کنترل مستقل مجوز به‌روز شده است. فهرست ۲۵ رکوردی با فیلتر وضعیت؛ هیچ داده مالی جدیدی نمایش داده نمی‌شود.

## مجوزها
تمام مجوزها با محدوده ALL. فروش: `sales.sales_order.view`، `items.items.view`، `sales.stock_production_request.view` و برای ثبت `sales.stock_production_request.create`. تولید: `production.work_order.view`، `items.items.view`، `production.stock_production_request.view` و برای تصمیم `production.stock_production_request.review`. هیچ نقش یا کاربر جدیدی مجوز خودکار دریافت نمی‌کند؛ قواعد موجود مدیر سیستم حفظ شده و review نیاز به مجوز صریح دارد.

## نصب
سرور را متوقف و از DB پشتیبان تهیه کنید؛ فایل‌های کامل را با حفظ مسیر کپی کنید. تنها Migration در انتظار باید `20261205080000_stock_production_requests` باشد. تعداد نهایی ۱۰۳. در صورت خطا/اختلاف توقف کنید. Seed، Reset یا نصب بسته لازم نیست.

```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npx tsc --noEmit
npx eslint 'modules/sales/stock-production-request-policy.ts' 'modules/sales/stock-production-request-service.ts' 'app/(erp)/sales/stock-requests' 'app/(erp)/production/stock-requests' 'components/layout/erp-shell.tsx' 'prisma/seed.ts' 'tests/sales-stock-production-request.test.cjs' 'tests/production-shell-navigation.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/sales-stock-production-request.test.cjs tests/sales-invoice-release.test.cjs tests/sales-final-invoice.test.cjs tests/accounting-quotation-settlement.test.cjs tests/sales-quotation-document.test.cjs tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs
```

## نتیجه واقعی محیط ساخت
بازسازی سورس از ZIP اصلی و بسته‌های قبلی تا اصلاحیه چاپ؛ ۱۰۲ Migration قبلی موجود است. ۵۳۷ تست منتخب اجرا شدند و همگی موفق بودند (۱۰ تست اختصاصی جدید + ۱ تست جدید ناوبری). TypeScript مستقل policy و بررسی نحوی فایل‌های تغییرکرده نیز موفق بود. وابستگی‌های کامل پروژه، Prisma Client و DB زنده در محیط ساخت در دسترس نبودند؛ Prisma validate، generate، tsc کامل، ESLint، Migration و آزمون عملی روی ویندوز باقی مانده‌اند.

## UAT ۵A (داده آزمایشی)
۱. کاربر فروش با مجوزهای مستقل یک درخواست ۲۵۰ عدد از محصول دارای BOM و مسیر مصوب ثبت کند. فهرست تولید آن را نشان دهد.
۲. کاربر تولید مستقل بررسی را با دلیل تأیید کند. انتظار: وضعیت تأیید تقاضا، نه دستور تولید؛ audit شامل شواهد و ۳ کیت پیشنهادی محاسباتی؛ هیچ رزرو یا حرکت انبار ایجاد نشود.
۳. ثبت‌کننده با مجوز بررسی هم نتواند درخواست خود را تصمیم‌گیری کند. محصول بدون BOM/مسیر معتبر تأیید نشود. درخواست ردشده در تاریخچه بماند. کاربر فقط‌خواندنی نتواند ثبت/بررسی کند.
۴. تاریخ گذشته، مقدار اعشاری، بیشتر از ۲۰۰۰ و کد کالای نامعتبر رد شوند.

## ادامه ۵B
پیوند یکتای WorkOrder یا رکورد آزادسازی مستقل به درخواست مصوب، کنترل CAS و تراکنش اتمیک؛ بررسی مجدد BOM/مسیر/ظرفیت/انبار در زمان آزادسازی؛ استفاده از محاسبه موجود `aggregateKitNeeds` و `prepareKitInTransaction` و سازوکار خرید کسری موجود، بدون ایجاد سفارش فروش یا مشتری صوری. بررسی پشتیبانی APS، گزارش‌ها و دریافت محصول نهایی در انبار از WorkOrder بدون salesOrderLineId. تأیید انسانی برنامه و مجوز مستقل آزادسازی. تولید مازاد با تقاضای مشتری اشتباه نشود. UAT واقعی ۵B و مراحل قبلی لازم است؛ اصلاحیه فاکتور، دفتر کل، برگشت وجوه وصول‌شده و اعلان لحظه‌ای همچنان خارج از این بسته‌اند.
