# Sahand ERP — Sales Phase 1D / درخواست تعریف فنی محصول

مبنای توسعه: سورس 20261203 و مراحل CRM تا 06 با اصلاحیه، سپس 1A/1B/1C. مرحله 1C با 420 تست موفق، TypeScript و ESLint بدون خطا در سیستم کاربر تأیید شده است.

## نصب
سرور توسعه را متوقف کنید. از سورس و دیتابیس نسخه پشتیبان معتبر بگیرید. همه فایل‌ها را دستی، با حفظ مسیرهای داخل ZIP، در ریشه پروژه کپی کنید. این بسته نصب‌کننده ندارد. Migration جدید فقط یک جدول، enum، index، FK و چهار تعریف Permission اضافه می‌کند؛ هیچ رکورد عملیاتی قبلی تغییر نمی‌کند. Schema و seed بر اساس نسخه CRM-06 بررسی و تکمیل شده‌اند. `db seed` یا reset لازم نیست. پیش از deploy، وضعیت migrationها را بررسی کنید؛ اگر migration قدیمی pending یا failed است یا validate خطا می‌دهد، ادامه ندهید. پس از deploy و generate، سرور را مجدداً راه‌اندازی کنید.

## مجوزها (همگی ALL)
| کاربر | مشاهده | اقدام |
|---|---|---|
| فروش | sales.sales_order.view + sales.product_request.view + items.items.view | sales.product_request.create |
| تولید | production.work_order.view + production.product_request.view + items.items.view | production.product_request.review |

مجوزهای جدید به هیچ نقش/کاربری در migration اختصاص نمی‌یابند؛ seed نیز از اعطای خودکار این چهار مجوز به مدیر سیستم مستثنا شده است. سیاست موجود مدیر سیستم برای مشاهده و ثبت همچنان برقرار است؛ تصمیم review طبق access-control موجود به مجوز صریح نیاز دارد. مجوزهای قبلی BOM/Item/Routing تغییر نکرده‌اند. کارتابل سراسری است، نه محدود به مشتری یا درخواست‌های شخصی؛ برای این مرحله انتخاب طراحی است. اطلاعات مشتری و پرداخت در مدل وجود ندارد. 

## گردش کار
۱. فروش > درخواست تعریف محصول (`/sales/product-requests`): نام و شرح فنی، کد محصول موجود اختیاری؛ ثبت به معنی ایجاد کالا، سفارش، BOM، رزرو یا دستور تولید نیست. برای محصول موجود فقط کد کالای نهایی فعال قابل قبول است.
۲. تولید > برنامه‌ریزی > درخواست‌های فنی محصول (`/production/product-requests`): ثبت شروع بررسی یا رد/تکمیل با دلیل. ثبت‌کننده حتی با مجوز بررسی نمی‌تواند درخواست خودش را تعیین تکلیف کند.
۳. کارشناس فنی با مجوزهای قبلی در بخش کالاها/BOM و مسیرهای تولید، محصول واقعی را تعریف/تصویب می‌کند. در کارتابل درخواست هیچ ویرایش یا تصویب مستقیم BOM/Routing وجود ندارد.
۴. تکمیل نیازمند SKU کالای نهایی فعال، دقیقاً یک BOM مصوب و مؤثر در زمان بررسی، خطوط BOM غیرخالی و بدون مواد optional (طبق سیاست کاتالوگ موجود)، و دقیقاً یک Routing مصوب و غیرخالی است. برای درخواست تکمیل کالای موجود، نتیجه باید همان شناسه کالا باشد. شناسه نسخه BOM و Routing در AuditLog ثبت می‌شود. تکمیل، سابقه تصمیم است؛ تضمین جاری آمادگی/موجودی/موعد نیست.
۵. فروش نتیجه و آخرین دلیل را در کارتابل می‌بیند. تاریخچه کامل تصمیم‌ها در AuditLog است. اعلان realtime و کارتابل اختصاصی فردی در این بسته اضافه نشده است.

## کنترل‌ها
فیلتر وضعیت و صفحه‌بندی 25 ردیف؛ بررسی مجوز سمت سرور در صفحه و هر action/transaction؛ read RepeatableRead و write Serializable؛ شناسه UUID برای retry ثبت بدون تکرار؛ نسخه CAS برای بررسی؛ رد/تکمیل نهایی؛ audit اتمیک؛ عدم تغییر موتور تولید/انبار/MRP/BOM/کیت 100تایی. درخواست بدون SKU می‌تواند به محصول موجود مشابه که مسئول فنی تأیید کرده متصل شود؛ هیچ تطبیق خودکار نام یا تأیید خودکار انجام نمی‌شود. آزمون واقعی اتصال به دیتابیس و صفحه در محیط ویندوز لازم است. 

## فرمان‌ها (در PowerShell ریشه پروژه)
```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npx tsc --noEmit
npx eslint 'modules/sales/product-request-policy.ts' 'modules/sales/product-request-service.ts' 'app/(erp)/sales/product-requests' 'app/(erp)/production/product-requests' 'components/layout/erp-shell.tsx' 'prisma/seed.ts' 'tests/sales-product-request.test.cjs' 'tests/production-shell-navigation.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs
```
`migrate status` قبل از deploy می‌تواند یک migration pending جدید گزارش کند که در این مرحله طبیعی است؛ فقط migration `20261203120000_product_definition_requests` باید pending باشد. در صورت هر اختلاف دیگر متوقف شوید. از PowerShell 5.1 استفاده می‌شود، دستورها به صورت جداگانه بررسی شوند و پس از خطای غیرمنتظره ادامه ندهید.

## نتایج محیط ساخت
453/453 تست منتخب موفق با Node 22.16.0 و TypeScript نصب سراسری. 10 تست اختصاصی جدید + 23 تست ناوبری تولید (یک مورد جدید). TypeScript strict فایل policy به‌صورت مستقل موفق؛ transpile فایل‌های TS/TSX در تست موفق. پروژه کامل فاقد node_modules و generated Prisma Client در محیط ساخت بوده، بنابراین Prisma validate/deploy، tsc کامل، ESLint واقعی، تست مرورگر و دیتابیس اجرا نشده‌اند. این موارد برای پذیرش محلی لازم‌اند. هیچ اتصال به دیتابیس اصلی برقرار نشده است.

## آزمون پذیرش (در محیط آزمایشی یا با داده مجاز)
- کاربر فروش با مجوز ثبت درخواست محصول جدید، و درخواست با کد کالای موجود را ثبت کند؛ درخواست در کارتابل تولید قابل مشاهده باشد.
- بررسی با حساب مستقل؛ تکمیل با SKU بدون BOM یا Routing مصوب باید خطا دهد. سپس با محصول واقعاً آماده و مطابق درخواست تکمیل شود؛ فروش نتیجه را مشاهده کند. خودتأییدی و اقدام روی درخواست بسته نباید ممکن باشد.
- کاربر فقط‌خواندنی فرم نبیند؛ کاربر با مجوز ناقص مستقیم URL را باز نکند. هیچ سفارش تولید/گردش انبار جدید توسط این درخواست تولید نشود.

مرحله بعدی: Phase 2 — پیش‌فاکتور با تخفیف قلم و ارزش افزوده اختیاری 10%، پس از پذیرش این مرحله. مالیات قانونی و صورتحساب رسمی باید جداگانه با قواعد معتبر کنترل شود. مرحله 3 حسابداری و پرداخت ترکیبی؛ مرحله 4 آزادسازی سفارش پس از تأیید مالی/فروش. تولید مازاد، QR عمومی کالا و توزیع مواد در مراحل جدا باقی مانده‌اند.
