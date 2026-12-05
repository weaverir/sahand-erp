# Sahand ERP — Sales Phase 1B: Stock Visibility

تاریخ مبنا: ۳ دسامبر ۲۰۲۶

## هدف
نمایش موجودی ثبت‌شده، موجودی قابل اتکا، رزروهای فعال و مقدار آزاد قابل تخصیص برای محصولات نهایی در کاتالوگ فروش، با استفاده از موتور فعلی انبار.

## فایل‌های بسته
این فایل‌ها را با حفظ مسیر در ریشه پروژه کپی و جایگزین کنید:

- `modules/sales/product-catalog-service.ts`
- `components/sales/product-catalog-workspace.tsx`
- `tests/sales-product-catalog.test.cjs`

فایل تست همراه این مرحله، اصلاح قبلی `module` به `loadedModule` را نیز حفظ می‌کند.

## مجوز
برای نمایش اطلاعات موجودی در کاتالوگ فروش، کاربر باید مجوز زیر را با محدوده `ALL` داشته باشد:

- `warehouse.stock.view`

این مجوز مستقل است. اگر مجوز وجود نداشته باشد یا محدوده آن `ALL` نباشد:
- کاتالوگ محصولات همچنان قابل مشاهده می‌ماند.
- هیچ پرس‌وجویی به `StockBalance` یا `StockReservation` انجام نمی‌شود.
- پنل موجودی با پیام عدم دسترسی نمایش داده می‌شود.

هیچ نقش یا مجوزی به‌صورت خودکار تغییر نمی‌کند.

## منبع داده و قواعد محاسبه
این مرحله هیچ مدل موجودی جدیدی نمی‌سازد و از موارد زیر استفاده می‌کند:

- `StockBalance`
- `StockReservation`
- `Batch`
- `StockLocation` و `Warehouse`
- `StockMeasurement`
- تابع موجود `projectStockAvailability` در `modules/warehouse/stock-availability-policy.ts`

تعریف شاخص‌ها:
- «موجودی ثبت‌شده»: جمع مقدارهای دفتر انبار در تمام وضعیت‌ها و محل‌ها؛ این عدد معادل شمارش فیزیکی تازه نیست.
- «موجودی قابل اتکا»: فقط موجودی `AVAILABLE` در انبار/محل فعال و بچ تأییدشده؛ برای واحدهای متری، وزنی و حجمی، گواهی اندازه‌گیری معتبر نیز لازم است.
- «رزروهای فعال»: مجموع رزروهای فعال همان قلم.
- «آزاد قابل تخصیص»: خروجی سیاست مشترک انبار، یعنی مقدار قابل اتکا پس از کسر رزروهای فعال، با کف صفر.
- موجودی نامطمئن، محدودشده و رزرو بدون پوشش جداگانه هشدار داده می‌شود.

برای جلوگیری از برداشت متفاوت، منطق محاسبه از سیاست مشترک انبار فراخوانی می‌شود و در فروش دوباره پیاده‌سازی نشده است.

## ایمنی و محدوده تغییر
- تمام خواندن‌ها در تراکنش `RepeatableRead` فعلی کاتالوگ انجام می‌شوند.
- فقط شناسه محصولات صفحه جاری (حداکثر ۲۴ محصول) برای خواندن موجودی استفاده می‌شود.
- سقف ردیف‌های مرتبط ۱۵٬۰۰۰ است؛ در صورت عبور، نتیجه ناقص به‌عنوان موجودی معتبر نمایش داده نمی‌شود.
- مسیر کاملاً فقط‌خواندنی است.
- هیچ تغییری در `StockBalance`، `StockReservation`، `StockMovement`، MRP، BOM، رزرو یا کیت‌های ۱۰۰تایی ایجاد نشده است.
- هیچ Migration، تغییر Schema یا Seed لازم نیست.

## نصب دستی
۱. از فایل‌های فعلی سه مسیر بالا نسخه پشتیبان بگیرید.
۲. سه فایل داخل ZIP را با حفظ مسیر جایگزین کنید.
۳. هیچ Migration یا `prisma generate` اجرا نکنید.
۴. دستورات زیر را در ریشه پروژه اجرا کنید.

## دستورات یکپارچه بررسی و رگرسیون

```powershell
npx tsc --noEmit
npx eslint 'modules/sales/product-catalog-service.ts' 'components/sales/product-catalog-workspace.tsx' 'tests/sales-product-catalog.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs
```

## نتیجه آزمون در محیط ساخت بسته
- تست‌های کاتالوگ و سیاست موجودی: ۲۶ موفق، صفر ناموفق.
- مجموعه رگرسیون منتخب فروش/CRM/انبار/MRP/کیت تولید: ۲۳۱ موفق، صفر ناموفق.
- تست‌های نحوی TypeScript/TSX برای فایل‌های تغییرکرده از طریق TypeScript transpile: موفق.
- اجرای `tsc --noEmit` و ESLint پروژه در این محیط انجام نشده است، چون `node_modules` پروژه در بسته سورس وجود نداشت؛ این دو دستور باید در محیط محلی پروژه اجرا شوند.

## شرط پایان مرحله
مرحله ۱B پس از موفقیت `tsc`، ESLint و مجموعه تست فوق در پروژه محلی تأیید می‌شود. سپس مرحله ۱C (نمایش وضعیت سفارش‌ها و فرایندهای تولید برای فروش) آغاز خواهد شد.
