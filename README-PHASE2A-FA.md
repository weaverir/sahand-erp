# Sahand ERP — Sales Phase 2A: پیش‌نویس پیش‌فاکتور و موتور قیمت‌گذاری
تاریخ: 2026-12-03

## مبنا و وضعیت
مرحله 1D روی محیط ویندوز: schema valid، migration `20261203120000_product_definition_requests` موفق (98 migration)، Prisma generate 6.19.3، TypeScript و ESLint بدون خطا، 453/453 تست منتخب موفق. آزمون عملی مرورگر و گردش فیزیکی UAT قبلی هنوز مستند نشده است.
نسخه کاری Phase 1D با ZIP تحویل‌شده (15/15 فایل مطابق) مبنا قرار گرفت. راهنمای محلی Next.js ارسالی برای Server Actions و Forms بررسی شد.

## دامنه این تحویل (فقط 2A)
- مسیر `/sales/quotations` در منوی فروش: ثبت پیش‌نویس روی مدل‌های موجود `Quotation` و `QuotationLine`، مشاهده اسناد جدید، اقلام و مبالغ، 25 سند در هر صفحه.
- 1 تا 20 ردیف، کد مشتری فعال و SKU کالای نهایی فعال، مقدار بر اساس واحد واقعی، قیمت واحد صحیح ریال، تخفیف درصدی یا مبلغ ثابت برای کل ردیف (یکی از دو نوع در هر ردیف). SKU تکراری در ردیف مستقل مجاز است. آماده بودن فنی/BOM یا موجودی شرط ثبت پیش‌نویس نیست و باید در مراحل تأیید بعدی بررسی شود.
- گزینه ارزش افزوده 10%، پیش‌فرض خاموش؛ نرخ فقط 0 یا 10، ذخیره در سند. این گزینه تجاری دلیل معافیت مالیاتی نیست؛ قواعد صورتحساب رسمی باید مستقل بررسی شود.
- محاسبات با BigInt در سرور و پیش‌نمایش یکسان در مرورگر؛ تعداد تا 4 رقم اعشار، قیمت واحد و تخفیف مبلغی ریال صحیح، درصد تا 4 رقم اعشار، سقف هر مبلغ/جمع 18 رقم و قیمت واحد/تخفیف مبلغی 14 رقم مطابق ظرفیت Decimal(18,4). برای مقادیر شمارشی اعشار غیرصفر ممنوع. اعداد ورودی لاتین بدون جداکننده.
- تصمیم محاسباتی 2A: مبلغ ناخالص هر ردیف = تعداد × قیمت واحد، گردکردن نیم به بالا به ریال؛ سپس تخفیف درصدی بر همان مبلغ ناخالص با گردکردن نیم به بالا (یا مبلغ ثابت کل ردیف)، خالص = ناخالص − تخفیف؛ جمع خالص ردیف‌ها × نرخ VAT و گردکردن نیم به بالا. مبلغ منفی، تخفیف بیشتر از ردیف و سرریز رد می‌شود. تخفیف 100% مجاز است؛ سیاست پذیرش فاکتور صفر در مرحله صدور جداگانه بررسی می‌شود.
- نسخه 1 محاسبات، نام و کد مشتری و کالا هنگام ثبت، مبالغ و اطلاعات درخواست در pricingSnapshot ذخیره می‌شوند. مبلغ ثابت در QuotationLine.discountAmount و نرخ در Quotation.vatRatePercent ثبت می‌شود. اسناد قدیمی مقدار null دارند؛ هیچ مالیات تاریخی حدس زده نمی‌شود. شماره پیش‌نویس PF-UUID یکتا است؛ شماره‌گذاری سند صادره مرحله 2B است.
- مجوزهای مستقل از قبل موجود: `sales.quotation.view`، `sales.customer.view`، `items.items.view` همگی ALL برای خواندن، و `sales.quotation.create` ALL برای ثبت. هیچ grant خودکاری انجام نمی‌شود. در صورت نداشتن مجوز ثبت فرم نمایش داده نمی‌شود. اگر یکی از مجوزهای خواندن ALL نباشد، هیچ سند/مشتری/کالایی خوانده نمی‌شود. کاربر فقط‌خواندنی امکان ثبت از طریق action نیز ندارد.
- ثبت تراکنشی Serializable با AuditLog، retry همسان با UUID و fingerprint و actor، جلوگیری از درج تکراری، read RepeatableRead و صفحه‌بندی محدود. Snapshot در مرحله 2B باید با داده جاری اقلام اعتبارسنجی و در زمان صدور قفل شود؛ جمع‌های ناسازگار در نمای جدید نمایش داده نمی‌شوند. نام‌های نمایش داده‌شده در فهرست اقلام جاری هستند؛ snapshot نام ثبت اولیه را نگه می‌دارد.

## خارج از دامنه و محدودیت‌ها
در 2A هنوز صدور/ارسال/چاپ سند، ویرایش یا لغو پیش‌نویس، جست‌وجوگر درون فرم (فعلاً کد مشتری و SKU از بانک/کاتالوگ وارد می‌شود)، تاریخ اعتبار، شماره‌گذاری رسمی، حسابداری، چک، فاکتور نهایی، ثبت سفارش اولیه در SalesOrder و درگاه اجباری تأیید مالی پیاده نشده‌اند. مسیر سفارش CRM قبلی عمداً تغییر نکرده و هنوز تابع قواعد فعلی است؛ این بسته به‌تنهایی جلوی تأیید مسیر قبلی بدون تأیید مالی را نمی‌گیرد. در 2B صدور و نسخه‌بندی و انتخاب مشتری/محصول، در 3 پرونده مالی و در 4 کنترل اجباری همه ورودی‌های سفارش جدید پیش از ارسال به تولید. هیچ تغییر در موتور BOM، MRP، QR، انبار یا دستور تولید. هیچ رزرو یا گردش موجودی توسط ثبت پیش‌نویس صورت نمی‌گیرد. اعلان realtime در این مرحله ندارد.

## نصب
سرور را ببندید و از دیتابیس و فایل‌های جایگزینی نسخه پشتیبان تهیه کنید. ZIP را با حفظ مسیرها در ریشه پروژه کپی کنید. فایل schema و ERP Shell جایگزین کامل هستند؛ سایر فایل‌های اجرایی جدیدند. نیازی به Seed، Reset یا نصب کتابخانه نیست. فقط migration `20261203130000_quotation_draft_pricing` باید pending باشد (99 migration بعد از deploy). در صورت خطای غیرمنتظره یا migration دیگری ادامه ندهید. خروجی هشدار deprecated مربوط به Prisma قدیمی مانع نیست. migration وضعیت دیتابیس اصلی را تغییر می‌دهد؛ در محیط ساخت اجرا نشده است.

```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npx tsc --noEmit
npx eslint 'modules/sales/quotation-pricing-policy.ts' 'modules/sales/quotation-draft-service.ts' 'app/(erp)/sales/quotations' 'components/layout/erp-shell.tsx' 'tests/sales-quotation-draft.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs
```

## نتیجه واقعی محیط ساخت
465/465 تست منتخب (453 قبلی + 12 جدید)، Node 22.16.0، TypeScript سراسری؛ بررسی TypeScript strict فایل policy به‌صورت مستقل و transpile فایل‌های TS/TSX در تست موفق. پروژه کامل در محیط ساخت فاقد node_modules و generated Prisma Client است؛ Prisma validate/deploy، tsc کامل، ESLint واقعی، تست مرورگر و آزمون عملی دیتابیس برای این مرحله اجرا نشده‌اند. تراکنش‌ها در تست سرویس با mock بررسی شده‌اند، نه DB زنده. هیچ اتصال به دیتابیس اصلی ایجاد نشده است.

## پذیرش عملی پیشنهادی (فقط داده مجاز/آزمایشی)
- مشتری فعال و محصول نهایی فعال، دو قلم: 100 × 10000 ریال با 5% تخفیف؛ 2 × 50000 با تخفیف 10000 ریال؛ خالص 1040000، VAT خاموش 0 و نهایی 1040000؛ VAT روشن 104000 و نهایی 1144000. ثبت و مشاهده اقلام و مبلغ، تاریخ و شماره. چک کنید DRAFT باقی بماند، سفارش/رزرو/دستور تولید ساخته نشود.
- کد مشتری/کالا نامعتبر، مقدار اعشاری کالای PIECE و تخفیف بیش از ناخالص رد شوند. حساب فقط‌خواندنی و حساب با مجوز ناقص را بررسی کنید.
- برای آزمون در DB اصلی داده غیرواقعی نسازید؛ محیط تست یا داده عملی مجاز استفاده شود.
