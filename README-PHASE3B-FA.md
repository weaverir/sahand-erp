# Sahand ERP – Phase 3B: مدیریت وضعیت پرداخت و تأیید شرایط مالی
تاریخ: ۳ دسامبر ۲۰۲۶. مبنا: Phase 3A نصب‌شده و گزارش ۴۹۰ تست موفق کاربر؛ ۱۰۰ Migration اعمال شده.

## امکانات
- وضعیت ثبت‌شده، وصول تأییدشده، برگشتی (فقط چک)، ابطال ثبت اشتباه (فقط ثبت وصول‌نشده).
- مبلغ پوشش معتبر، وصول تأییدشده، چک در انتظار وصول، واریز در انتظار تأیید و سابقه چک برگشتی مستقل‌اند. مبالغ BigInt.
- تأیید حسابداری فقط بعد از پوشش کامل مبلغ با واریزهای تأییدشده و چک‌های معتبر. چک وصول‌نشده می‌تواند پوشش بدهد ولی نقد وصول‌شده نیست. چک برگشتی پوشش نیست؛ پس از ثبت جایگزین، تأیید مجدد ممکن است.
- لغو تأیید با دلیل و بازگشایی؛ ثبت برگشت چک قبل از تبدیل پیش‌فاکتور به سفارش، تأیید را خودکار در همان تراکنش لغو می‌کند. تأیید وصول چک معتبر، تأیید مالی موجود را لغو نمی‌کند.
- پس از تأیید، افزودن پرداخت و ابطال ثبت قفل است؛ برای اصلاح بازگشایی لازم است. ثبت اشتباه را ابطال و با شناسه ردیف جدید ثبت کنید. ثبت ابطال‌شده حذف نمی‌شود. چک برگشتی به صورت تاریخی باقی می‌ماند.
- دو مجوز مستقل `accounting.sales_settlement.update` و `accounting.sales_settlement.approve` با ALL؛ مجوز view نیز لازم است. create مستقل است. هیچ نقش یا کاربری خودکار مجوز نمی‌گیرد. همان کنترل صریح مدیر سیستم حفظ می‌شود. یک حسابدار دارای همه مجوزها می‌تواند خودش ثبت و تأیید کند (تفکیک مجوز، نه الزام دو نفر).
- فروش در صفحه جزئیات سند فقط وضعیت مالی را با مجوزهای موجود مشاهده سند/مشتری/کالا می‌بیند؛ شماره حساب، شناسه چک، دلیل حسابداری یا جزئیات پرداخت به فروش ارسال نمی‌شود.
- ثبت دلیل، عامل و نسخه قبلی/بعدی در AuditLog؛ تراکنش Serializable و CAS. نسخه پرونده اکنون برابر تعداد کل ردیف‌ها + تعداد تصمیم‌هاست. مبلغ سند و digest بررسی می‌شوند.

## Migration
`20261203150000_quotation_settlement_decisions`؛ کل ۱۰۱. ستون‌ها و enum افزایشی، همه پرداخت‌های قبلی REGISTERED و بدون تأیید مالی. شاخص یکتای قبلی با شاخص یکتای شرطی PostgreSQL برای همه ردیف‌های غیر VOIDED جایگزین می‌شود؛ هیچ ردیفی پاک نمی‌شود. شاخص شرطی در SQL migration تعریف شده است و در نسخه فعلی Prisma مستقیماً با @@unique قابل بیان نیست؛ در تغییرات آینده schema مراقب حفظ شاخص باشید. Migration قبلی را ویرایش نکنید.

## نصب دستی
قبل از تغییر نسخه پشتیبان، توقف سرور و کپی مسیرها. فایل‌های کامل آماده جایگزینی؛ بدون installer. پیش از deploy باید فقط Migration جدید در انتظار باشد. در صورت خطا توقف؛ Seed یا Reset اجرا نکنید.
```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npx tsc --noEmit
npx eslint 'modules/accounting/quotation-settlement-policy.ts' 'modules/accounting/quotation-settlement-service.ts' 'app/(erp)/accounting' 'app/(erp)/sales/quotations/[id]/page.tsx' 'prisma/seed.ts' 'tests/accounting-quotation-settlement.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/accounting-quotation-settlement.test.cjs tests/sales-quotation-document.test.cjs tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs
```
## وضعیت تست
501/501 تست منتخب Node (490 قبلی + 11 جدید) با کد بازسازی‌شده و TypeScript سراسری نصب‌شده در محیط ساخت موفق. Policy با tsc مستقل strict و ده فایل TS/TSX با transpileModule بررسی شدند. Prisma validate/deploy/generate، tsc کامل، ESLint و تست واقعی PostgreSQL و UI محلی اجرا نشده‌اند؛ وابستگی‌ها و دیتابیس زنده در محیط ساخت موجود نیستند.

## سناریو پذیرش در DB آزمایشی
پیش‌فاکتور صادرشده ۱۰۰۰ ریال؛ ثبت ۴۰۰ واریز + ۶۰۰ چک؛ تأیید شرایط مالی قبل از تأیید واریز رد شود. تأیید وصول واریز و سپس شرایط مالی؛ فروش فقط وضعیت تأیید ببیند. مبلغ وصول‌شده ۴۰۰ بماند. برگشت چک، تأیید لغو و مانده ۶۰۰ شود. ثبت جایگزین و تأیید مجدد. ابطال ثبت اشتباه با دلیل و ثبت مجدد همان شماره در ردیف جدید؛ دوباره همان مرجع غیرابطال‌شده ثبت نشود. آزمون با کاربر بدون مجوز و درخواست قدیمی؛ بدون نوشتن رکورد ناخواسته. داده واقعی برای آزمایش ثبت نکنید.

## محدودیت‌ها
- هنوز فاکتور نهایی، دروازه مالی سفارش قدیمی/CRM، ثبت دفتر کل، سند حسابداری و اعلان لحظه‌ای فعال نشده‌اند. تولید و انبار تغییر نکرده‌اند.
- تأیید وصول بر اساس ثبت دستی مستندات حسابدار است؛ نه استعلام بانک. زمان تصمیم در AuditLog است؛ تاریخ وقوع واقعی وصول جداگانه ذخیره نمی‌شود. برگشت وجه وصول‌شده یا اصلاح ثبت وصول‌شده نیازمند گردش برگشت مستقل است؛ در این مرحله ممنوع.
- پرونده پیش‌فاکتور تبدیل‌شده هنوز از کارتابل فعلی خارج است؛ پیگیری وصول/برگشت بعد از تبدیل باید در مرحله ۴ همراه با سیاست اثر روی سفارش و فاکتور طراحی شود. قبل از تکمیل آن، استفاده عملیاتی کامل توصیه نمی‌شود.
- حداکثر ۵۰ ردیف تاریخی (شامل ابطال‌شده) برای هر پرونده. نبود پرونده به معنی عدم تأیید؛ هنوز وضعیت رد مستقل ندارد، حسابدار می‌تواند تأیید نکند یا با دلیل بازگشایی کند. وضعیت فروش در بازخوانی صفحه منعکس می‌شود نه realtime.
- مالیات ۱۰٪ انتخابی طبق مرحله ۲ و قواعد سند قبلی؛ بدون تغییر.
