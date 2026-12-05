# مرحله ۶A — QR نوع کالا

مبنای این بسته: ۵B-2B و اصلاحیه ESLint، تأیید محلی ۹۷۳ تست قبلی و ۵۳ تست اصلاحیه. ۱۰۵ migration اعمال شده است. این بسته migration، seed، package.json یا تغییر موتور عملیاتی ندارد.

## نصب
فقط فایل‌های کامل ZIP را در ریشه پروژه با حفظ مسیرها جایگزین کنید. پوشه‌های اصلی app، modules، components و tests نباید داخل permissions کپی شوند. سپس دستورهای انتهای این فایل را اجرا کنید. هیچ Reset یا نصب پکیج جدید لازم نیست؛ همان کتابخانه qrcode که در صفحات قبلی پروژه استفاده شده به‌کار می‌رود.

## عملکرد
- صفحه /warehouse/item-labels و لینک سایدبار/نمای کلی انبار؛ فهرست تمام کالاهای فعال (۲۵ ردیف در هر صفحه)، جست‌وجو با SKU و نام، شناسایی با اسکن.
- شناسه ثابت SH-ITEM-V1:<Item.id> از شناسه واقعی رکورد کالا ساخته می‌شود، نه SKU. بدون migration، تخصیص دستی یا ذخیره رشته تکراری. تغییر نام/SKU هویت QR را تغییر نمی‌دهد. کالاهای غیرفعال قابل بازیابی نیستند.
- چاپ برچسب مستقل از بچ و بسته فیزیکی؛ QR حاوی نشانی صفحه داخلی در origin جاری مرورگر است. برای استفاده روی گوشی، برچسب از آدرس شبکه/دامنه قابل دسترس گوشی چاپ شود، نه localhost. پس از تغییر origin ممکن است چاپ مجدد لازم باشد؛ شناسه متنی ثابت روی برچسب باقی است.
- اسکن با دوربین معمولی گوشی و باز کردن لینک در مرورگر دارای نشست مجاز ERP؛ یا واردکردن متن QR/URL با اسکنر متصل یا دستی در فرم شناسایی. اگر نشست وجود ندارد ابتدا ورود و سپس باز کردن مجدد لینک لازم است. در این نسخه دوربین داخل صفحه راه‌اندازی نمی‌شود؛ قابلیت مستقیم در مرحله فیش خروج بررسی می‌شود.
- ورودی QR فقط به شناسه تبدیل می‌شود؛ برنامه از روی URL واردشده به سایت خارجی نمی‌رود. QR کیت/بسته پذیرفته نمی‌شود. QR مجوز و مدرک اصالت یا مالکیت فیزیکی نیست؛ برچسب قابل تکثیر است.
- مشاهده و شناسایی: هر دو warehouse.stock.view و items.items.view با ALL، کنترل در تراکنش سمت سرور. چاپ در رابط با items.items.export و ALL؛ چون شناسه در نمای مشاهده دیده می‌شود، این کنترل به معنی جلوگیری مطلق از ساخت برچسب توسط فرد دارای داده نیست. مجوز جدید یا تخصیص خودکار نداریم.
- هیچ رزرو، خروج، انتقال، بچ یا سند مالی ایجاد نمی‌شود. QR نوع کالا مقدار و بچ را مشخص نمی‌کند؛ بعداً در فیش خروج از کاربر گرفته می‌شود. از QR نوع کالا برای دور زدن ردیابی کیت/بسته استفاده نشود.

## تست عملی ضروری
۱. کاربر مجاز برچسب یک کانکتور و یک محصول نهایی را چاپ کند؛ از آدرس قابل دسترس گوشی.
۲. اسکن روی گوشی واقعی یا اسکنر متصل، مشاهده نام/SKU/واحد صحیح، بدون تغییر موجودی یا ایجاد سند.
۳. کاربر بدون scope ALL از صفحه و lookup منع شود؛ کاربر فقط مشاهده دکمه چاپ نبیند؛ QR کیت/بسته و کالای غیرفعال رد شود.
۴. نام یا SKU کالای آزمایشی تغییر کند؛ QR قبلی همان کالا را پیدا کند.
۵. خروج جزئی از بسته و فیش خروج هنوز در ۶A فعال نشده‌اند. تست فیزیکی UAT قبلی نیز باز است.

## تست‌ها

```powershell
npx tsc --noEmit
npx eslint 'modules/warehouse/item-label-policy.ts' 'modules/warehouse/item-label-service.ts' 'app/(erp)/warehouse/item-labels' 'app/(erp)/warehouse/page.tsx' 'components/layout/erp-shell.tsx' 'tests/warehouse-item-labels.test.cjs' --max-warnings 0
node --experimental-transform-types --test tests/sales-stock-production-release.test.cjs tests/sales-stock-production-request.test.cjs tests/sales-invoice-release.test.cjs tests/sales-final-invoice.test.cjs tests/accounting-quotation-settlement.test.cjs tests/sales-quotation-document.test.cjs tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs tests/production-supply-progress.test.cjs tests/production-supply-purchase.test.cjs tests/production-supply-forecast-service.test.cjs tests/production-supply-preventive-service.test.cjs tests/production-supply-preventive.test.cjs tests/production-aps-supply-scenario.test.cjs tests/sales-production-release.test.cjs tests/supply-purchase-cycle.test.cjs tests/production-supply-conditional-readiness.test.cjs tests/production-aps-service.test.cjs tests/sales-production-release-assessment.test.cjs tests/production-supply-forecast-notification.test.cjs tests/warehouse-item-labels.test.cjs
```

نتیجه محیط ساخت: ۹۸۰/۹۸۰ تست منتخب (۷ تست جدید)، صفر خطا؛ بررسی strict TypeScript مستقل policy و بررسی نحوی فایل‌های تغییرکرده موفق. node_modules و Prisma Client واقعی در این محیط وجود ندارند، بنابراین tsc کامل/ESLint و چاپ، اسکن گوشی و دیتابیس واقعی باید در محیط محلی تأیید شوند. در صورت خطا توقف و ارسال خروجی. مجموع migration همچنان ۱۰۵.
