# Phase 36 V9 — مرکز یکپارچه SIPE

پیش‌نیاز: نصب تمام بسته‌ها تا V8.5 و رفع خطاهای آن‌ها. فایل‌های این بسته کامل هستند؛ در ریشه پروژه جایگزین شوند. هیچ Migration، کتابخانه جدید یا عملیات نصب خودکار لازم نیست.

مسیر `/production/aps/center` از تولید، APS، فروش (در صورت مجوز)، تأمین پیشگیرانه و ناوبری تولید قابل دسترسی است. بخش اصلی نیازمند `production.work_order.view` با ALL است؛ بخش برنامه نیازمند `production.aps.view`، تأمین نیازمند `warehouse.stock.view` و `items.items.view`، فروش نیازمند `sales.sales_order.view` و ورودی تولید نیازمند `production.sales_review.view` با ALL هستند. ادمین ضمنی در سرویس جدید پذیرفته نمی‌شود. هیچ مجوزی تغییر نمی‌کند.

هر بخش در snapshot مستقل RepeatableRead با کنترل مجدد مجوز و زمان بررسی خود خوانده می‌شود. خرابی منبع به وضعیت ناموجود تبدیل می‌شود، نه صفر. نمودار بار دستگاه فقط زمان ثبت‌شده نسخه‌های مصوب مرتبط با دستور فعال در افق ۱۴ روز است، نه بهره‌برداری، زمان آزاد یا بررسی سلامت جاری. هدف و خروجی به تفکیک دستور مقایسه می‌شوند. جمع مقادیر مواد با واحدهای متفاوت انجام نمی‌شود. شمار خروج انبار، تعداد سفارش‌هایی با وضعیت DISPATCHED در کل سوابق است؛ نه تحویل به مشتری. در تأمین، unsupportedCount تعداد انواع مواد در دستورات بدون شواهد قابل تطبیق است. حداکثر ۲۰ دستور، ۸ دستگاه و ۱۰ مورد اقدام در نمای خلاصه دیده می‌شود؛ صفحات اصلی جزئیات را حفظ می‌کنند. محاسبه APS/MRP جدید، تصویب، تغییر سیاست یا ثبت خودکار انجام نمی‌شود.

آزمون‌ها: مجموعه رگرسیون انتخاب‌شده ۱۲۳۴ تست موفق با Node experimental-transform-types و TypeScript موجود در محیط ساخت. Strict TypeScript موتور خلاصه‌سازی و transpileModule فایل‌های TS/TSX تغییرکرده بررسی شده است. کل پروژه، Prisma واقعی، ESLint، Next build و UI مرورگر در این محیط به علت نبود وابستگی‌های نصب‌شده/دیتابیس بررسی نشده‌اند. آزمایش عملی کل چرخه با داده آزمایشی در محیط کاربر هنوز لازم است.

```powershell
npx tsc --noEmit
npx eslint . --quiet
$testFiles = Get-ChildItem .\tests -File | Where-Object { $_.Name -match '^(production-aps|production-supply|notification-|sales-production-release|production-operation-standard|production-overview|production-managed-assignment|sales-production-timeline|crm-order-integration|warehouse-purchase-order|warehouse-purchase-receipt|warehouse-purchase-request)' } | ForEach-Object { $_.FullName }
node --import tsx --test $testFiles
```
