# Sahand ERP — Phase 36 V8.2

این بسته بعد از V8.1.1 نصب می‌شود. فایل‌ها را در ریشه پروژه جایگزین کنید. بدون migration، نصب کتابخانه یا تغییر داده.

مسیر: `/production/aps/deviation` (لینک از صفحه اصلی APS). نیازمند `production.work_order.view` و `production.aps.view` با دامنه ALL.

- نسخه‌های مصوب فعال در یک snapshot خوانده می‌شوند. نسخه‌های ابطال‌شده از گزارش خارج هستند.
- هدف تجمعی در زمان پایان برنامه آخرین عملیات هر پک ثبت می‌شود. خروجی تجمعی فقط مقدار سالم مستند آخرین ایستگاه هر پک است؛ خروجی ایستگاه‌های میانی دوباره جمع نمی‌شود.
- تأیید مستقل، تطابق دقیق پک، مسیر، تخصیص، دستگاه، اپراتور و جلسه و توالی مراحل کنترل می‌شوند. شواهد ناسازگار موجب نیاز به بررسی می‌شوند؛ نبود تأیید اثبات نبود تولید نیست.
- هشدار وابستگی در ۲۴ ساعت آینده، پایان برنامه بدون تأیید، کسری خروجی، تأیید دیرهنگام و نزدیک موعد با هدف مستند ناکامل نمایش داده می‌شوند. انحراف تأیید با زمان واقعی پایان فیزیکی متفاوت است.
- نمودار پلکانی زمان واقعی ثبت‌شده را نشان می‌دهد، نه پیش‌بینی ادامه تولید. هیچ رزرو، تخصیص، نسخه مصوب، تعهد فروش یا اطلاعات مالی تغییر نمی‌کند. صدور اعلان خودکار یا برنامه جایگزین در این بسته نیست.
- سقف ۲۰۰ نسخه فعال، ۶۰۰۰ عملیات و شواهد مطابق سقف موجود APS؛ تجاوز از سقف یا خرابی شواهد ساختاری، گزارش ناقص منتشر نمی‌کند. گزارش به تفکیک دستور است و مقادیر کالاهای متفاوت جمع نمی‌شوند.

## تست

```powershell
npx tsc --noEmit
npx eslint . --quiet
$testFiles = Get-ChildItem .\tests -File | Where-Object { $_.Name -match '^(production-aps|production-supply|notification-|sales-production-release|production-operation-standard|production-overview|production-managed-assignment|sales-production-timeline|crm-order-integration|warehouse-purchase-order|warehouse-purchase-receipt|warehouse-purchase-request)' } | ForEach-Object { $_.FullName }
node --import tsx --test $testFiles
```

در محیط بازسازی: ۱۱۹۵ تست موفق، ۰ ناموفق؛ ۱۱ تست جدید. Strict TypeScript هسته محاسباتی پاس شد. TypeScript کل پروژه، ESLint، Build، اجرای مرورگر و دیتابیس واقعی در محیط کاربر لازم است.
