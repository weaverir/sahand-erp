# Sahand ERP — Phase 36 V8.3

بسته افزایشی برای سورس تأییدشده V8.2. فایل‌های کامل را در ریشه پروژه جایگزین کنید. Migration یا کتابخانه جدید ندارد.

## کاربرد
در `/production/aps/deviation` یک نسخه مصوب فعال را انتخاب کنید و لینک «بررسی برنامه جایگزین» را بزنید. صفحه `/production/aps/recovery?baselineId=...` با افق ۱ تا ۱۴ روز و حاشیه ۰ تا ۱۲۰ دقیقه محاسبه می‌کند. چهار مجوز سراسری production.work_order.view، production.aps.view، warehouse.stock.view و items.items.view ضروری هستند. هیچ مجوز یا نقش جدیدی اضافه نشده است.

نسخه فعلی و تمام نسخه‌های دیگر در دیتابیس دست‌نخورده هستند. فقط در محاسبه، بازه‌های نسخه انتخاب‌شده آزاد و بازه‌های دیگر (شامل پیشنهادهای سایر سفارش‌ها در سناریوی عادی) محافظت می‌شوند. از تخصیص‌های واقعی موجود، استاندارد مصوب، شواهد معتبر مواد و کنترل‌های موجود APS استفاده می‌شود. پنجره دارای هم‌پوشانی مرخصی تأییدشده یا توقف گزارش‌شده/تأییدشده به‌طور کامل حذف می‌شود. در صورت پوشش ناقص، پایان کل دستور منتشر نمی‌شود. گانت و جدول تفاوت عملیات فقط پیش‌نمایش هستند؛ هیچ توکن تصویب یا ثبت جدیدی تولید نمی‌شود.

## محدودیت
فقط یک دستور RELEASED با پک‌های دقیق نسخه مصوب، بدون سابقه حواله ایستگاه (حتی پیشنهاد انتقال)، رسید محصول، برگشت مواد، اجرای قدیمی یا پک تاریخی اضافی بررسی می‌شود. بازبرنامه‌ریزی پک در جریان، تخصیص جدید، جلسات فرضی، تغییر اولویت گروهی، اعلان خودکار انحراف و تصویب اتمیک جایگزین در این بسته نیست. نرخ استاندارد به کار می‌رود نه نرخ تطبیقی. پیش‌نمایش تعهد فروش یا مجوز ابطال نسخه قبلی نیست؛ تصمیم انسانی و گردش کار موجود لازم است.

## بررسی
۹ تست جدید در production-aps-service.test.cjs؛ ۱۲۰۴ تست رگرسیون موفق در محیط بازسازی‌شده با Node 22 و experimental-transform-types. Strict TypeScript هسته و بررسی نحوی فایل‌های تغییرکرده موفق. TypeScript کل پروژه، ESLint، Build، Prisma runtime و مرورگر روی دیتابیس واقعی آزمایش نشده‌اند.

```powershell
npx tsc --noEmit
npx eslint . --quiet
$testFiles = Get-ChildItem .\tests -File | Where-Object { $_.Name -match '^(production-aps|production-supply|notification-|sales-production-release|production-operation-standard|production-overview|production-managed-assignment|sales-production-timeline|crm-order-integration|warehouse-purchase-order|warehouse-purchase-receipt|warehouse-purchase-request)' } | ForEach-Object { $_.FullName }
node --import tsx --test $testFiles
```
