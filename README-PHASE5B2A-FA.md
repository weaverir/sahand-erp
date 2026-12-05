# مرحله ۵B-2A — تأمین کسری تولید مازاد و گردش خرید

مبنا: نسخه ۵B-1 تأییدشده با ۱۰۴ migration و ۵۴۴ تست در محیط کاربر.

## نصب
سرور را ببندید و از دیتابیس نسخه پشتیبان تهیه کنید. فایل‌ها را با حفظ مسیر در پروژه کپی کنید. از reset و seed استفاده نکنید. فقط migration جدید `20261205100000_stock_production_supply` باید در انتظار اجرا باشد؛ مجموع ۱۰۵ migration.
در صورت خطا در هر دستور یا اختلاف در migrationها ادامه ندهید. پس از تأیید Prisma validate و migrate status، دستورات بعد را اجرا کنید. در Windows PowerShell دستورهای زیر متوالی هستند؛ خودکار در خطا متوقف نمی‌شوند.

```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npx tsc --noEmit
npx eslint 'modules/sales/stock-production-request-policy.ts' 'modules/sales/stock-production-release-service.ts' 'modules/sales/stock-production-supply-policy.ts' 'modules/warehouse/production-supply-progress-policy.ts' 'modules/warehouse/production-supply-progress-service.ts' 'modules/warehouse/production-supply-service.ts' 'modules/warehouse/supply-forecast-service.ts' 'app/(erp)/production/stock-requests/[id]/release/actions.ts' 'app/(erp)/production/stock-requests/[id]/release/form.tsx' 'app/(erp)/warehouse/production-supply/page.tsx' 'app/(erp)/warehouse/production-supply/[requestId]/page.tsx' 'tests/sales-stock-production-release.test.cjs' 'tests/production-supply-progress.test.cjs' 'tests/production-supply-purchase.test.cjs' 'tests/production-supply-forecast-service.test.cjs' --max-warnings 0
node --experimental-transform-types --test tests/sales-stock-production-release.test.cjs tests/sales-stock-production-request.test.cjs tests/sales-invoice-release.test.cjs tests/sales-final-invoice.test.cjs tests/accounting-quotation-settlement.test.cjs tests/sales-quotation-document.test.cjs tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs tests/production-supply-progress.test.cjs tests/production-supply-purchase.test.cjs tests/production-supply-forecast-service.test.cjs tests/production-supply-preventive-service.test.cjs tests/production-supply-preventive.test.cjs tests/production-aps-supply-scenario.test.cjs tests/sales-production-release.test.cjs tests/supply-purchase-cycle.test.cjs
```

نتیجه مورد انتظار ۸۷۸ تست موفق. در محیط ساخت Node 22.16 با experimental-transform-types اجرا شده است؛ این پرچم برای مجموعه‌های قدیمی دارای parameter properties ضروری است. TypeScript مستقل policyها موفق بوده است. کامپایل کامل و ESLint و Prisma validate در محیط کاربر لازم است زیرا node_modules و client کامل پروژه در محیط ساخت وجود ندارد.

## گردش
- درخواست مصوب تولید مازاد، در همان فرم آزادسازی دو حالت دارد: رزرو مواد موجود و ثبت کسری (پیش‌فرض فرم) یا رزرو کامل و بازگشت کل عملیات در کسری.
- موتور موجود prepareKitInTransaction در حالت allowIncomplete استفاده می‌شود. هیچ تغییر در منطق BOM، ۱۰۰تایی، QR، خروج و تکمیل کیت صورت نگرفته است.
- نیاز و رزرو واقعی در همان تراکنش Serializable تطبیق داده می‌شوند؛ کسری اولیه از مقدار نیاز منهای رزرو واقعی محاسبه می‌شود، نه از موجودی اسمی. تاریخ نیاز از شروع پیشنهادی ساخت است.
- هر کسری مثبت یک ProductionSupplyRequest با stockWorkOrderId ایجاد می‌کند. منشأ فروش همچنان salesOrderId است؛ CHECK دقیقاً یکی را الزامی می‌کند. شاخص یکتا برای هر دستور ساخت مستقل و ماده، FK واقعی. هیچ مشتری یا سفارش فروش ساختگی وجود ندارد. Migration داده‌های قدیمی را تغییر نمی‌دهد ولی محدودیت NOT NULL روی ستون salesOrderId را به قاعده دقیقاً یک منشأ تبدیل می‌کند.
- کارتابل /warehouse/production-supply هر دو منشأ را نمایش می‌دهد؛ جزئیات همان موتور محاسبه موجودی آزاد، رزرو، حواله و خرید در جریان را دارد. انتخاب تأمین‌کننده، تبدیل به درخواست خرید، تأیید مستقل، ایجاد و تأیید سفارش خرید مطابق مکانیزم موجود است. سفارش خرید خودکار تأیید نمی‌شود. ورود کالا هم جداگانه است و رزرو جدید به top-up واقعی نیاز دارد.
- مجوز جدید یا تغییر نقش ندارد. دسترسی مستقیم از همان مجوزهای قبلی و ALL عبور می‌کند.
- شواهد کامل آزادسازی جدید در AuditLog ثبت می‌شود. شواهد مخدوش، منشأ دوگانه، رزرو ناسازگار، کسری منقضی یا تداخل تراکنش اجازه ایجاد خرید نمی‌دهند.

## تست عملی ضروری (دیتابیس آزمایشی)
۱. درخواست مصوب ۵۰۰ محصول شمارشی با یک کانکتور در BOM و ۳٪ ضایعات؛ موجودی آزاد معتبر ۳۰۰. در حالت رزرو موجود، نیاز ۵۱۵، پوشش ۳۰۰ و کسری ۲۱۵ است؛ خروج فیزیکی صفر.
۲. حالت پوشش کامل در همان وضعیت کمبود، با بازگشت تمام نوشته‌ها. از درخواست آزمایشی مستقل استفاده شود.
۳. خرید را از کارتابل تأمین ایجاد و با کاربر مستقل تأیید کنید. در صورت رسید جدید یا تغییر کسری، تأیید مبلغ قبلی نباید انجام شود. درخواست خرید به معنای موجودی نیست.
۴. رسید واقعی و کنترل کیفیت؛ سپس از کارتابل کیت‌ها تکمیل رزرو را انجام دهید و QR قبلی را حفظ کنید. خروج کیت ناقص ممنوع است.
۵. سفارش فروش قبلی را در همان کارتابل بررسی کنید. دسترسی فقط با مجوزهای مستقل قبلی برقرار است.

## خارج از این بسته
پیش‌بینی تجمیعی preventive MRP، سناریوی مشروط APS و اعلان مدیرعامل برای منشأ مستقل در مرحله ۵B-2B تکمیل می‌شود. Reader فعلی برای مواد درگیر با دستور مستقل همچنان fail-closed (بدون ادعای سلامت) است؛ هشدار این محدودیت به صفحه جزئیات اضافه شده است. این مرحله نه اعلان بلادرنگ و نه ثبت خودکار PO انجام می‌دهد. سوابق آزادسازی‌های کامل ۵B-1 عوض نشده‌اند. تا تکمیل پیش‌بینی و آزمون UAT واقعی، از محیط آزمایشی استفاده کنید.
