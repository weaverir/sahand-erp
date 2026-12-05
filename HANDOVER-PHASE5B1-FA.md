# دفترچه تحویل — Sahand ERP / Sales Phase 1B
تاریخ: ۳ دسامبر ۲۰۲۶

## وضعیت
مرحله ۱A (کاتالوگ محصولات نهایی) در محیط محلی کاربر با ESLint موفق و ۱۵۵ تست موفق تأیید شد.
مرحله ۱B (نمایش موجودی در کاتالوگ فروش) در بسته فعلی پیاده‌سازی و در محیط ساخت بسته با ۲۳۱ تست رگرسیون منتخب موفق بررسی شد؛ تأیید نهایی محلی هنوز باید با `tsc` و ESLint انجام شود.

## مبنای سورس
بسته بر اساس آرشیو `sahand-source-final-20261203-074121.zip` و overlayهای CRM-03B تا CRM-06 و اصلاحیه‌هایشان، سپس بسته Phase 1A ساخته شده است. فایل تست Phase 1A با اصلاح `module` به `loadedModule` که کاربر قبلاً در محیط محلی اعمال و تست کرده بود، حفظ شده است.

## تغییرات Phase 1B
۱. `modules/sales/product-catalog-service.ts`
- بررسی مستقل `warehouse.stock.view`.
- موجودی فقط در صورت داشتن مجوز `ALL` خوانده می‌شود.
- نبود مجوز انبار، نمایش کاتالوگ را مسدود نمی‌کند؛ فقط اطلاعات موجودی پنهان می‌شود.
- موجودی از `StockBalance` و رزروها از `StockReservation` خوانده می‌شوند.
- از تابع مشترک `projectStockAvailability` استفاده می‌شود.
- داده‌ها در همان تراکنش `RepeatableRead` خوانده می‌شوند.
- سقف امن ۱۵٬۰۰۰ ردیف برای موجودی و رزرو رعایت می‌شود.
- هیچ عملیات نوشتنی در سرویس اضافه نشده است.

۲. `components/sales/product-catalog-workspace.tsx`
- پنل موجودی در کارت هر محصول اضافه شد.
- نمایش موجودی ثبت‌شده، موجودی قابل اتکا، رزرو فعال و آزاد قابل تخصیص.
- هشدار برای موجودی نامطمئن، محدودشده و رزرو بدون پوشش.
- عدم ادعای شمارش فیزیکی تازه.

۳. `tests/sales-product-catalog.test.cjs`
- اصلاح نام متغیر `module` به `loadedModule` حفظ شد.
- تست تجمیع موجودی و رزرو.
- تست جلوگیری از خواندن موجودی بدون مجوز `ALL`.
- تست transpile فایل‌های TypeScript/TSX.

## تصمیمات و قیود حفظ‌شده
- هیچ موجودی موازی ایجاد نشده است.
- هیچ Migration یا تغییر Prisma Schema/Seed در Phase 1B وجود ندارد.
- هیچ تغییر در موتور MRP، BOM، رزرو تولید، MaterialIssueKit یا پک‌های ۱۰۰تایی ایجاد نشده است.
- QR کالا و QR پک تولید همچنان دو مفهوم جدا هستند.
- فروش فقط خواننده موجودی است؛ این مرحله هیچ رزرو یا خروجی ایجاد نمی‌کند.
- `warehouse.stock.view` به‌صورت خودکار به هیچ نقش/کاربری اعطا نمی‌شود.

## تعریف موجودی
- «موجودی ثبت‌شده» مجموع دفتر انبار است، نه شمارش فیزیکی تازه.
- «موجودی قابل اتکا» تابع سیاست فعلی انبار است: AVAILABLE، محل/انبار فعال، بچ تأییدشده و برای واحدهای اندازه‌گیری‌شده گواهی معتبر.
- «رزروهای فعال» از StockReservation خوانده می‌شوند.
- «آزاد قابل تخصیص» از تابع مشترک انبار محاسبه می‌شود.
- مقادیر نامطمئن و محدودشده از مقدار آزاد قابل اتکا جدا می‌مانند.

## نتیجه آزمون در محیط ساخت بسته
- ۲۶ تست کاتالوگ/سیاست موجودی PASS.
- ۲۳۱ تست منتخب CRM، فروش، ناوبری، انبار، MRP و کیت تولید PASS.
- اجرای `tsc --noEmit` و ESLint کامل در محیط ساخت بسته ممکن نبود؛ پروژه `node_modules` نداشت. کاربر باید هر دو را در پروژه محلی اجرا کند.

## گام بعدی
پس از تأیید محلی Phase 1B، مرحله ۱C آغاز شود:
- نمایش سفارش‌های تأییدشده و در انتظار تولید برای فروش.
- نمایش وضعیت برنامه‌ریزی، ظرفیت و زمان‌بندی تولید.
- فقط خواندن از گردش فعلی تولید/APS؛ بدون تغییر موتور برنامه‌ریزی یا ایجاد گردش موازی.


# الحاقیه مرحله ۱C

# Sahand ERP — Sales Phase 1C (2026-12-03)

پیش‌نیاز: مرحله ۱B تأییدشده (۲۳۱ تست، TypeScript و ESLint موفق). بسته فایل‌های کامل است؛ بدون نصب‌کننده. پیش از جایگزینی سه فایل قبلی (صفحه فروش، ERP Shell، تست sales-order-workspace-ui) از آن‌ها نسخه پشتیبان بگیرید. همه مسیرها نسبت به ریشه پروژه هستند. هیچ Migration، تغییر schema، نصب پکیج، نوشتن داده یا بازسازی Prisma لازم نیست.

## تغییرات
مسیر `/sales/production` در منوی فروش و صفحه اصلی فروش؛ مشاهده صرفاً خواندنی سفارش‌های CONFIRMED در PRODUCTION_PENDING/SCHEDULE_PROPOSED که هنوز release ندارند؛ چهار وضعیت فعال WorkOrder، جست‌وجو و صفحه‌بندی ۳۰ ردیف، سفارش مرتبط، مقدار و تاریخ دستور. فهرست ورودی حداکثر ۳۰ مورد قدیمی‌تر است، شمارش‌ها کامل. ظرفیت استاندارد فعال دستگاه فعال با Routing مصوب و تاریخ فعال‌سازی معتبر؛ اعتبار نرخ با parseRate/parseCapacityRange موجود بررسی می‌شود؛ حداکثر ۴۰۰ استاندارد، اگر سقف یا شواهد نامعتبر یا چند نسخه فعال یکسان باشد پنل ظرفیت منتشر نمی‌شود. حداقل/حداکثر قدیمی تعریف‌نشده نامشخص است. خروجی دستگاه بر ساعت مفید است نه ظرفیت آزاد.

APS: خواندن readApsDeviationInTransaction و summarizeSipeDeviation موجود؛ snapshot مستقل با کنترل مجدد مجوز. برای پیشرفت فقط شناسه ثابت دستور و تطابق وضعیت و هدف با snapshot اول، بدون تغییر دستور، استفاده می‌شود. بدون شواهد معتبر، درصد پیشرفت نشان داده نمی‌شود. خروجی مستند آخرین ایستگاه نه رسید انبار و نه تحویل مشتری است. بار زمانی مصوب ۱۴ روز آینده حداکثر ۲۰ دستگاه با ساعت، نه درصد بهره‌برداری. هشدارها همان هشدارهای مستند برنامه هستند، گلوگاه قطعی نیستند. موتور APS/MRP/کیت و فروش موجود تغییر نکرده است.

## مجوزها
سه مجوز سراسری ALL لازم: sales.sales_order.view، production.work_order.view، items.items.view. APS اختیاری با production.aps.view سراسری و بدون دسترسی ضمنی مدیر سیستم مانند SIPE. عدم دسترسی APS به معنی نبود داده نیست. هیچ grant جدیدی ایجاد نشده و موتور مجوز تغییر نکرده است. مسیر جدید هیچ اکشن نوشتنی ندارد.

## بررسی
۴۲۰ تست منتخب در نسخه بازسازی‌شده تا ۱B موفق؛ ۱۱ تست جدید. تست قدیمی منوی فروش برای لینک کاتالوگ و پایش و ترتیب کنترل‌های مجوز به‌روز شد؛ سایر بررسی‌ها حفظ شدند. تست‌های سرویس از mock و سیاست‌های واقعی استفاده می‌کنند؛ TypeScript کامل، ESLint واقعی، دیتابیس زنده و UI مرورگر در محیط بررسی قابل تأیید نبودند (وابستگی‌های کامل موجود نیست). تست عملی محلی: با کاربر فروش دارای مجوزهای لازم وارد صفحه شوید؛ اعداد و تاریخ‌ها را با کارتابل فروش، تولید، SIPE و استاندارد دستگاه تطبیق دهید. بدون مجوز APS صفحه باید بماند و اطلاعات APS پنهان شود. بدون یکی از سه مجوز پایه صفحه ممنوع باشد. هیچ عملیات نوشتنی انجام ندهید.

```powershell
npx tsc --noEmit
npx eslint 'modules/sales/production-visibility-service.ts' 'app/(erp)/sales/production/page.tsx' 'app/(erp)/sales/page.tsx' 'components/layout/erp-shell.tsx' 'tests/sales-production-visibility.test.cjs' 'tests/sales-order-workspace-ui.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs
```

## ادامه
پس از تأیید محلی، مرحله ۱D درخواست تعریف محصول/BOM و مسیر تولید؛ سپس پیش‌فاکتور با تخفیف قلم و VAT اختیاری ۱۰٪ (تنظیم تجاری با رعایت قواعد مالیاتی)، تعیین تکلیف مالی ترکیبی بانکی/چک، تأیید مستقل حسابداری و فروش، تولید مازاد، QR SKU، فیش خروج و تخصیص مواد. BOM فعلی به ازای یک واحد است؛ موتور کیت نیاز ۱۰۰ محصول را با ضایعات محاسبه می‌کند. انبار بسته ۱۰۰تایی اجباری ندارد؛ کیت و QR تولید حفظ می‌شوند. رزرو و خروج فیزیکی جدا هستند. هیچ تأیید عملی UAT یا صحت دیتابیس اصلی جدید اعلام نشده است.


## الحاقیه Phase 1D — 2026-12-03

مرحله 1C طبق خروجی کاربر: 420/420، tsc و ESLint موفق. مرحله 1D آماده نصب و پذیرش محلی است؛ نتیجه عملی هنوز تأیید نشده.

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


---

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


## الحاقیه مرحله 2B — 2026-12-03

# Sahand ERP — Sales Phase 2B: ویرایش، صدور و چاپ پیش‌فاکتور
تاریخ: 2026-12-03

## مبنا
مرحله 2A روی ویندوز: Prisma validate، deploy (99 migration)، generate، TypeScript، ESLint و 465/465 تست منتخب موفق. نسخه کاری 2A مبنای توسعه است. مستندات محلی Next.js 16.4.6 درباره Server Actions، Forms و Route Handlers مرور شدند.

## امکانات
- `/sales/quotations`: جست‌وجوی مشتری و کالای نهایی فعال با نام/کد (حداقل 2 نویسه، حداکثر 20 نتیجه، جست‌وجوی صریح)؛ امکان ورود کد دقیق نیز حفظ شده است. کنترل سمت سرور و محاسبات 2A بدون تغییر.
- `/sales/quotations/[id]`: نمایش نسخه ذخیره‌شده و مبالغ، ویرایش پیش‌نویس و صدور با تأیید صریح. برای ویرایش، updatedAt به عنوان نسخه خوش‌بینانه و CAS استفاده می‌شود؛ در تراکنش Serializable تغییر سربرگ، جایگزینی اقلام پیش‌نویس و AuditLog حاوی نسخه قبل و بعد انجام می‌شود. هیچ سند متصل به سفارش یا سند غیر DRAFT ویرایش یا صادر نمی‌شود. اطلاعات ساخت اولیه و fingerprint اولیه حفظ می‌شوند؛ retry ساخت اولیه سند را بازنویسی نمی‌کند.
- هنگام صدور، تطبیق نسخه قیمت‌گذاری، مبلغ، مقادیر و شناسه‌های اقلام واقعی، نرخ و مبلغ تخفیف و مالیات، فعال بودن مشتری و محصولات و تطابق نام/واحد فعلی با نسخه ذخیره‌شده بررسی می‌شوند. مبلغ صفر برای صدور رد می‌شود (تصمیم محافظه‌کارانه این بسته؛ پیش‌نویس صفر همچنان مجاز است). وضعیت موجود SENT به معنای «صادرشده» استفاده می‌شود و issueDate و شواهد صدور در snapshot ذخیره می‌شوند؛ این وضعیت اثبات ارسال یا دریافت مشتری نیست. صدور نسخه ذخیره‌شده است؛ تغییرات فرم باید قبل از صدور ذخیره شوند. شماره یکتای قبلی PF-UUID حفظ می‌شود، شماره رسمی ترتیبی نیست.
- `/sales/quotations/issued`: فهرست اسناد صادرشده جدید با صفحه‌بندی 25. اسناد تاریخی بدون قیمت‌گذاری جدید وارد این گردش نمی‌شوند.
- `/sales/quotations/[id]/print`: HTML مستقل راست‌چین، A4، نام شرکت، مشخصات ذخیره‌شده مشتری و کالا، شماره و تاریخ شمسی تهران، تعداد/نرخ/تخفیف/جمع/مالیات؛ Ctrl+P یا Print مرورگر برای چاپ یا Save as PDF. هیچ اسکریپت یا منبع بیرونی ندارد؛ متن‌ها escape و پاسخ private/no-store و CSP محدود است. فقط سند صادرشده با مجوز مستقل چاپ. اطلاعات فعلی نام مشتری یا کالا جایگزین نسخه چاپی نمی‌شود. این قالب، پیش‌فاکتور تجاری است، نه صورتحساب رسمی مالیاتی؛ شماره رسمی/لوگو/مهر/امضا/ارسال خودکار در این مرحله ندارد.
- دسترسی خواندن: سه مجوز `sales.quotation.view`، `sales.customer.view`، `items.items.view` همگی ALL؛ ثبت `sales.quotation.create`، ویرایش `sales.quotation.update`، صدور `sales.quotation.approve`، چاپ `sales.quotation.export` همگی مستقل و ALL. کلیدها در seed موجود هستند، هیچ grant یا تغییر schema انجام نمی‌شود. همان مسیر ناوبری قبلی فقط با عنوان «پیش‌فاکتورها».
- قفل سند صادرشده در سرویس‌های این مرحله اعمال شده، نه trigger غیرقابل دورزدن در دیتابیس؛ در مرحله مالی و تبدیل سفارش باید همه مسیرهای جدید آن را حفظ کنند. پس از صدور، این بسته اصلاحیه/ابطال/تجدید نسخه ندارد. وضعیت CONVERTED هنوز در این گردش پیاده نشده است. صدور به خودی خود مالیات قانونی یا تحویل مشتری را تأیید نمی‌کند.

## نصب و تست
از فایل‌های جایگزینی بکاپ بگیرید؛ ZIP را با حفظ مسیرها در ریشه پروژه کپی کنید. هیچ migration، Prisma Generate، Seed، Reset یا نصب وابستگی لازم نیست. شمار migration همان 99 باقی می‌ماند.

```powershell
npx tsc --noEmit
npx eslint 'modules/sales/quotation-document-service.ts' 'modules/sales/quotation-print.ts' 'app/(erp)/sales/quotations' 'components/layout/erp-shell.tsx' 'tests/sales-quotation-document.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/sales-quotation-document.test.cjs tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs
```

## نتایج واقعی محیط ساخت
479/479 تست منتخب (465 قبلی + 14 جدید) در Node 22.16.0 با TypeScript سراسری. تست‌های سرویس mock تراکنش هستند؛ بررسی نحوی TS/TSX در تست موفق است. به علت نبود node_modules و generated Prisma Client، TypeScript کل پروژه و ESLint و مرورگر/چاپ و آزمون DB واقعی در محیط ساخت اجرا نشده‌اند. هیچ اتصال به DB اصلی یا تغییر داده واقعی انجام نشد.

## پذیرش عملی (داده مجاز در محیط تست)
با کاربر دارای مجوزهای مستقل، مشتری و محصول را با نام جست‌وجو، انتخاب، پیش‌نویس را ثبت و تغییر دهید. نمونه دو ردیف مرحله 2A با VAT روشن 1,144,000 ریال. در دو تب بازکردن همان سند، پس از ذخیره یکی، عملیات نسخه قدیمی باید رد شود. صدور با تأیید صریح؛ بعد از صدور دکمه ویرایش/صدور نباشد. چاپ A4 و Save as PDF را در مرورگر بررسی کنید. دسترسی مستقیم چاپ بدون export باید 403 بدهد. نام محصول/مشتری پس از صدور در نسخه چاپی ثابت باشد. هیچ SalesOrder، WorkOrder یا StockReservation ایجاد نشود. در دیتابیس اصلی داده آزمایشی غیرمجاز نسازید.

## خارج از دامنه و ادامه
مرحله 3: پرونده مالی متصل به نسخه صادرشده، چند ردیف پرداخت بانکی/چک، وضعیت وصول مستقل، تأیید مالی حسابدار؛ مرحله 4: فاکتور نهایی و کنترل اجباری تمام مسیرهای سفارش جدید (از جمله CRM قدیمی) قبل از ارسال به تولید. مسیر قبلی سفارش هنوز عمداً تغییر نکرده و الزام تأیید مالی سراسری فعال نشده است. مراحل 5 تولید مازاد، 6 QR عمومی کالا/فیش خروج، 7 تحویل سرپرست و تخصیص اپراتورها، 8 UAT و رگرسیون. مکانیزم BOM/MRP/رزرو و کیت‌های 100تایی، HR و مجوزهای قبلی دست‌نخورده هستند. اعلان لحظه‌ای و تحویل فیزیکی مشتری در این بسته نیستند.


## الحاقیه مرحله 3A — 2026-12-03

# Sahand ERP — Phase 3A: پرونده مالی و ثبت شواهد پرداخت
تاریخ 2026-12-03

## مبنا و وضعیت
مرحله 2B در محیط ویندوز: tsc، ESLint و 479/479 تست منتخب موفق. چاپ واقعی هنوز تایید نشده. بسته جدید مبتنی بر نسخه 2B و 99 migration است. مستندات محلی Next.js درباره امنیت Server Actions و اعتبارسنجی/مجوز مجدد خوانده شده‌اند.

## دامنه
- `/accounting/settlements` فهرست 25 تایی پیش‌فاکتورهای SENT جدید و تبدیل‌نشده؛ اعتبار دقیق در صفحه جزئیات `/accounting/settlements/[id]` بررسی می‌شود. بدون نیاز به مجوز گسترده فروش یا حقوق و دستمزد برای مسیر مستقیم.
- پرونده یکتا به Quotation و نسخه updatedAt، digest SHA-256 محتوای اعتبارسنجی‌شده و مبلغ ریالی قطعی آن متصل است. از validator مرحله 2B استفاده می‌شود، نه محاسبه موازی. اولین ثبت پرداخت، پرونده را ایجاد می‌کند. ردیف‌های بعدی با CAS و تراکنش Serializable اضافه می‌شوند. اگر نسخه یا محتوای سند تغییر کند، عملیات مسدود می‌شود.
- واریز بانکی و چک دریافت‌شده (مبلغ صحیح ریالی، بانک، شماره پیگیری یا شناسه چک، تاریخ دریافت؛ برای چک شعبه و سررسید اجباری). تاریخ ورودی میلادی و نمایش تاریخ شمسی؛ تاریخ دریافت نمی‌تواند بعد از روز تهران باشد. تاریخ سررسید گذشته نیز قابل ثبت است. مبلغ‌ها دقیق با BigInt؛ مانده بدون ثبت و جمع واریز و چک جدا هستند. هیچ مبلغی به عنوان وجه وصول‌شده یا تاییدشده اعلام نمی‌شود.
- هر پرونده حداکثر 50 ردیف؛ اضافه‌پرداخت ممنوع؛ شماره پیگیری یا شناسه یکتای چک با ترکیب روش/نام نرمال‌شده بانک/شناسه در DB یکتا است. نام بانک استاندارد وارد شود؛ این کنترل جای استعلام بانکی نیست. برای چک ترجیحاً شناسه یکتای صیادی وارد شود. شماره تکراری مشروع در یک بانک ممکن است نیازمند سیاست دقیق‌تر در آینده باشد.
- ثبت تکراری همان شناسه و اطلاعات و عامل ثبت بدون نوشتن دوباره است. ثبت جدید، نسخه پرونده را افزایش می‌دهد و AuditLog در همان تراکنش ثبت می‌شود. خطای هم‌زمانی یا تکرار به خطای قابل فهم تبدیل می‌شود. ثبت اولیه داده خام بانکی است، نه سند دفتر کل و نه تایید تراکنش بانکی.
- مجوزهای مستقل `accounting.sales_settlement.view` و `accounting.sales_settlement.create`، هر دو ALL. کلیدها در migration/seed ایجاد می‌شوند؛ هیچ RolePermission یا UserPermission خودکار اضافه نمی‌شود. استثنای محدود به همین namespace در access-control باعث می‌شود حتی مدیر فنی سیستم نیازمند مجوز صریح باشد. رفتار بقیه کلیدها تغییر نکرده است. صفحه اصلی حسابداری هنوز مجوز قدیمی payroll.view را حفظ کرده؛ مسیر مستقل در سایدبار به مجوز پرونده مالی وابسته است.
- فیش/سند دریافت، اصلاح/ابطال پرداخت اشتباه، وصول یا برگشت چک، تأیید مالی، اعتبار خرید، مجوز صدور فاکتور، وضعیت مالی در پنل فروش و ثبت حسابداری دوبل در این مرحله نیستند. هیچ تغییر سفارش/تولید/انبار/BOM/MRP/کیت ایجاد نمی‌شود. مسیر قدیمی CRM هنوز نیازمند کنترل اجباری مالی مرحله 4 است. تا مرحله اصلاح/ابطال و تایید، فقط در محیط تست یا با داده مجاز آزمایشی استفاده شود، نه ثبت دریافتی واقعی.

## نصب
سرور را ببندید و از دیتابیس و فایل‌های جایگزینی نسخه پشتیبان تهیه کنید؛ ZIP را با حفظ مسیرها در ریشه پروژه کپی کنید. فقط migration 20261203140000_quotation_settlements باید pending باشد. تعداد migration بعد از این مرحله 100 است. در صورت اختلاف یا خطا توقف کنید. Seed/Reset و نصب پکیج جدید لازم نیست.

```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npx tsc --noEmit
npx eslint 'modules/accounting/quotation-settlement-policy.ts' 'modules/accounting/quotation-settlement-service.ts' 'modules/sales/quotation-document-service.ts' 'modules/permissions/access-control.ts' 'app/(erp)/accounting' 'components/layout/erp-shell.tsx' 'prisma/seed.ts' 'tests/accounting-quotation-settlement.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/accounting-quotation-settlement.test.cjs tests/sales-quotation-document.test.cjs tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs
```

## نتیجه واقعی محیط ساخت
490/490 تست منتخب موفق (479 قبلی + 11 جدید). کنترل strict TypeScript مستقل policy و transpile TS/TSX در تست موفق. در این محیط node_modules پروژه و generated Prisma Client موجود نیستند، بنابراین prisma validate/deploy، tsc کامل و ESLint واقعی، آزمون دیتابیس زنده و مرورگر اجرا نشده‌اند. سرویس‌ها با mock تراکنش آزموده شده‌اند؛ rollback واقعی DB باید در محیط آزمایشی بررسی شود. هیچ اتصال به دیتابیس اصلی ایجاد نشده است.

## آزمون عملی پیشنهادی در محیط آزمایشی
پیش‌فاکتور صادرشده 1,144,000 ریالی انتخاب شود. ثبت 400,000 ریال واریز، چک 500,000 ریالی و چک 244,000 ریالی با شناسه‌های مستقل. مانده صفر اما همچنان در انتظار تعیین تکلیف مالی. ثبت مازاد و شناسه تکراری رد شود. کاربر فقط مشاهده نتواند ثبت کند. حساب مدیر سیستم بدون grant صریح دسترسی نداشته باشد. در دو تب روی یک پرونده، ثبت با نسخه قدیمی رد شود. بررسی کنید هیچ سفارش، سند حسابداری، رزرو یا دستور تولید ایجاد نشده است.

## ادامه
3B: اصلاح/ابطال مستند و کنترل‌شده ثبت اشتباه، تفکیک وصول/برگشت چک و وضعیت مالی، تأیید مستقل حسابداری و نمایش نتیجه به فروش. 4: فاکتور نهایی و قفل اجباری تمام مسیرهای ورود سفارش به تولید پس از تأیید مالی و فروش؛ حفظ سفارش‌های تاریخی. مراحل 5 تا 8 بدون تغییر.


---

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


گام بعد: ۴A بررسی فاکتور نهایی و همه مسیرهای سفارش/CRM؛ حفظ تأیید مستقل فروش، جلوگیری از bypass، امکان کنترل چک بعد از تبدیل و حفظ گردش تولید. هیچ تغییر مرحله ۴ در این بسته انجام نشده است.


---

# مرحله ۴A — صدور فاکتور نهایی داخلی

پیش‌نیاز: مرحله ۳B با ۱۰۱ Migration و ۵۰۱ تست تأیید شده. فایل‌های بسته کامل هستند و با حفظ مسیر جایگزین شوند.

- فاکتور یکتا به پیش‌فاکتور SENT، نسخه، digest، مبلغ دقیق و تأیید فعلی حسابداری متصل است. صدور نیازمند مجوز صریح sales.final_invoice.approve با ALL و سه مجوز مشاهده پیش‌فاکتور، مشتری و کالا است. صادرکننده نمی‌تواند همان تأییدکننده مالی باشد. چاپ نیازمند sales.quotation.export است.
- شماره داخلی INV-<quotation UUID>؛ سند پس از صدور از این سرویس ویرایش نمی‌شود. تأیید مالی می‌تواند بعداً لغو شود؛ سند صادرشده تاریخی باقی می‌ماند. اطلاعات بانک و چک در پاسخ فروش وجود ندارد.
- از صفحه جزئیات پیش‌فاکتور صادرشده وارد «فاکتور نهایی» شوید. صدور هیچ سفارش، دستور تولید یا رزروی ایجاد نمی‌کند.
- این فاکتور داخلی است، نه صورتحساب الکترونیکی مالیاتی یا سند دفتر کل. ابطال/اصلاحیه، مدیریت چک پس از تبدیل، و دسترسی سند پس از تبدیل پیش‌فاکتور باید در مراحل بعد تکمیل شود. مسیرهای قدیمی تأیید سفارش هنوز تغییر نکرده‌اند و تا ۴B نباید این گردش را عملیاتی نهایی تلقی کرد.

## نصب
قبل از Migration پشتیبان دیتابیس بگیرید و سرور را متوقف کنید. فقط 20261203160000_sales_final_invoice باید pending باشد. تعداد نهایی ۱۰۲. دستورها را به ترتیب اجرا کنید؛ اگر validate یا status اختلاف غیرمنتظره داشت توقف کنید. Seed و Reset لازم نیست.

## اعتبارسنجی
در محیط ساخت ۵۰۹ تست منتخب از جمله ۸ تست جدید اجرا و موفق شدند. تست‌های سرویس با mock و تحلیل نحوی اجرا شدند. Prisma validate، تولید Client، tsc کامل، ESLint و بررسی واقعی DB و چاپ روی ویندوز باقی مانده‌اند.

## ادامه ۴B
قبل از ورود سفارش به تولید، همه مسیرهای قدیمی تأیید، تبدیل و آزادسازی بررسی شوند. اعتبار مالی جاری در تراکنش نهایی بررسی شود؛ فاکتور موجود به تنهایی مجوز آزادسازی نیست. حفظ مسیر APS و رزروها و تاریخچه سفارش‌های قبلی؛ تعیین تکلیف چک‌های بعد از تبدیل و جلوگیری از دور زدن مالی.


# مرحله ۴B-1 — تأیید نهایی فروش و ارسال به کارتابل تولید
پایه: مرحله ۴A، ۱۰۲ migration و ۵۰۹ تست موفق در ویندوز کاربر.
بدون migration، بدون نصب پکیج و بدون seed. فایل‌ها را با حفظ مسیر جایگزین کنید.

- از جزئیات پیش‌فاکتور صادرشده، فاکتور نهایی را باز کنید. تأیید نهایی فروش جداگانه است. اگر سفارش CRM/دستی قبلاً وارد شده، شماره کامل CRM-... و همان تاریخ درخواستی را وارد کنید. فقط برای سفارش کاملاً جدید شماره را خالی بگذارید. کنترل انطباق سفارش موجود با مشتری، ردیف، کالا، مقدار، نرخ و تاریخ؛ شماره و خطوط موجود و رابطه CRM حفظ می‌شوند.
- مجوزهای مشاهده پیش‌فاکتور، مشتری، کالا و سفارش با ALL، تأیید صریح sales.sales_order.approve با ALL؛ برای ایجاد سفارش جدید sales.sales_order.create با ALL. ثبت‌کننده پیش‌فاکتور و تأییدکننده مالی نمی‌توانند ارسال را انجام دهند؛ برای اتصال سفارش موجود، ثبت‌کننده سفارش نیز مجاز نیست.
- نسخه پرونده مالی و فاکتور در تراکنش Serializable کنترل و رکورد مالی قفل می‌شود. تبدیل، اتصال یا ایجاد سفارش و بررسی تولید و ثبت audit در همان تراکنش انجام می‌شوند. وضعیت PRODUCTION_PENDING به کارتابل موجود وارد می‌شود؛ بدون ایجاد WorkOrder یا رزرو یا تغییر MRP/APS.
- مسیر قدیمی SALES_APPROVE از API مسدود شده است؛ ثبت پیش‌نویس، رد سفارش، سفارش‌های قبلاً تأییدشده و بررسی تولید دست‌نخورده‌اند. تأیید سند پس از تبدیل قابل تکرار نیست. پیش‌فاکتور CONVERTED و نسخه فاکتور همچنان قابل مشاهده و چاپ هستند؛ updatedAt سند عمداً حفظ می‌شود تا نسخه تجاری و digest تغییر نکند.
- منبع قطعی مبلغ، تخفیف مبلغی و مالیات، فاکتور و پیش‌فاکتور مرتبط است؛ ساختار فعلی SalesOrderLine فقط تخفیف درصدی دارد. مبلغ خالص از نرخ سفارش استنباط نشود.
- به‌دلیل سقف موتور تولید، ارسال بیش از ۱۰ ردیف یا محصول تکراری رد می‌شود. پیش‌فاکتور قبلی ممکن است تا ۲۰ ردیف داشته باشد؛ حل این اختلاف و اصلاحیه سند باقی مانده است.
- محدودیت مهم: عملیات وصول/برگشت و ثبت جایگزین پس از تبدیل هنوز بسته است؛ برای سفارش واقعی، تا مرحله ۴B-2 از این گردش استفاده نکنید. در ۴B-2 باید پیگیری چک پس از تبدیل، نمایش کسری و تصمیم درباره توقف یا ادامه تولید بررسی شود، بدون حذف سابقه یا لغو خودکار. این بسته برای تست است.
- ۱۲۰ تست مستقیم (قبل از افزودن تست سند تبدیل‌شده) موفق؛ ۱۷ تست نهایی فاکتور/ارسال بعد از اصلاحات موفق (همپوشانی دارند). اجرای رگرسیون بزرگ‌تر تا ۴۲۴ موفق پیش رفت ولی کامل نشد؛ دو مجموعه اضافی به خاطر TypeScript parameter property در strip-only mode Node 22.16.0 اجرا نشدند. TypeScript کامل و ESLint و UAT DB در محیط محلی باید تأیید شود. هیچ تغییری روی DB کاربر انجام نشده است.


---

# مرحله ۴B-2 — پیگیری مالی پس از ارسال سفارش و رفع ناسازگاری قیمت و تعداد اقلام
پایه تأییدشده: ۴B-1، ۱۰۲ migration و ۵۱۸ تست موفق در ویندوز کاربر. این بسته هیچ migration یا مجوز جدید ندارد. تمام فایل‌ها کامل هستند و باید با حفظ مسیر جایگزین شوند.

## رفتار جدید
- فهرست حسابداری، سند صادرشده و تبدیل‌نشده و نیز سند تبدیل‌شده دارای سفارش، پرونده مالی و فاکتور را نمایش می‌دهد. قبل از دسترسی به پرونده تبدیل‌شده، نسخه، مبلغ، digest و snapshot فاکتور و پیوند سفارش احراز می‌شوند. سند نامعتبر به گردش مالی وارد نمی‌شود.
- حسابدار دارای مجوزهای قبلی می‌تواند چک دریافت‌شده را پس از ارسال وصول/برگشت بزند، ثبت اشتباهِ وصول‌نشده را طبق قواعد قبلی ابطال کند، جایگزین ثبت کند و تأیید را بازگرداند. چک برگشتی از پوشش حذف و تأیید جاری خودکار لغو می‌شود؛ سند و سفارش، رزرو، APS/MRP، پک‌ها و سابقه دست‌نخورده می‌مانند. فروش هشدار می‌بیند؛ توقف یا ادامه تولید تصمیم عملیاتی مستقل است، نه لغو خودکار. هیچ اعلان لحظه‌ای یا قفل ارسال فیزیکی جدید اعمال نشده است.
- در جزئیات سفارش انتخاب‌شده فروش، با مجوزهای مستقل سراسری مشاهده سفارش، پیش‌فاکتور، مشتری و کالا، فاکتور قطعی مرتبط از سرویس موجود مجدداً اعتبارسنجی و مبلغ تخفیف هر ردیف، مبلغ خالص، جمع تخفیف، VAT و مبلغ نهایی دقیق نمایش داده می‌شود. این داده‌ها به تولید و کاربران فاقد مجوز منتقل نمی‌شوند. در صورت خطا مبلغ نامعتبر نمایش داده نمی‌شود. منبع قطعی فاکتور است؛ مدل SalesOrderLine و نرخ ناخالص قبلی تغییر نکرده‌اند. بازخوانی فاکتور یک snapshot جداگانه دارد و رابطه سفارش در آن دوباره کنترل می‌شود.
- محدودیت موجود موتور تولید (۱۰ محصول متمایز) برای ثبت، ویرایش و صدور سند جدید و صدور فاکتور اعمال می‌شود. parser تاریخی ۲۰ ردیف دست‌نخورده است تا digest و چاپ سند قدیمی تغییر نکند. سند قدیمی نامنطبق همچنان خواندنی است، اما صدور/ارسال ندارد؛ اصلاح پیش‌نویس ممکن است. اصلاحیه یا ابطال سند صادرشده نامنطبق هنوز نیازمند گردش مستقل است.
- هیچ تغییری در موتور تولید، انبار، MRP، APS، کیت‌های ۱۰۰تایی، تاریخچه یا داده‌های واقعی ایجاد نشده است. مجوزهای ۳A، ۳B و ۴A/۴B-1 همچنان معتبرند.

## نصب
فایل‌های بسته را با حفظ مسیر جایگزین کنید. migration، generate، seed و نصب کتابخانه لازم نیست.

```powershell
npx tsc --noEmit
npx eslint 'modules/accounting/quotation-settlement-service.ts' 'modules/sales/quotation-pricing-policy.ts' 'modules/sales/quotation-draft-service.ts' 'modules/sales/quotation-document-service.ts' 'modules/sales/final-invoice-service.ts' 'modules/sales/order-service.ts' 'app/(erp)/accounting/settlements/page.tsx' 'app/(erp)/accounting/settlements/[id]/page.tsx' 'app/(erp)/accounting/settlements/actions.ts' 'app/(erp)/sales/quotations/form.tsx' 'app/(erp)/sales/quotations/[id]/page.tsx' 'app/(erp)/sales/quotations/[id]/invoice/page.tsx' 'components/orders/order-desk.tsx' 'tests/accounting-quotation-settlement.test.cjs' 'tests/sales-quotation-draft.test.cjs' 'tests/sales-quotation-document.test.cjs' 'tests/sales-production-intake.test.cjs' 'tests/sales-order-workspace-ui.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/sales-invoice-release.test.cjs tests/sales-final-invoice.test.cjs tests/accounting-quotation-settlement.test.cjs tests/sales-quotation-document.test.cjs tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs
```
انتظار: ۵۲۶ تست موفق. در محیط ساخت مجموعه ۵۲۶ تست با Node 22.16.0 موفق بود؛ پس از آخرین اصلاح صرفاً تایپی در کامپوننت، ۳۱ تست UI نیز دوباره موفق شدند. بررسی نحوی ۱۳ فایل TS/TSX و بررسی تایپی مستقل pricing-policy موفق بود. TypeScript کل پروژه، ESLint و UAT روی DB آزمایشی کاربر همچنان لازم است؛ وابستگی کامل پروژه و Prisma Client در محیط ساخت موجود نیست.

## UAT مالی (فقط داده آزمایشی)
۱. پیش‌فاکتور ۱۰۰۰ ریالی با ۴۰۰ واریز وصول‌شده و ۶۰۰ چک ثبت کنید. حسابدار تأیید کند، فروش فاکتور صادر و جداگانه ارسال کند. حسابداری باید پرونده را پس از ارسال ببیند.
۲. چک را برگشتی کنید. انتظار: پوشش ۴۰۰، مانده ۶۰۰، تأیید جاری لغو، هشدار فروش، فاکتور قابل چاپ، بدون لغو سفارش و بدون تغییر رزرو یا تولید.
۳. چک جدید ۶۰۰ ثبت کنید؛ تأیید مجدد شرایط مالی. انتظار: هشدار رفع، تاریخچه چک برگشتی محفوظ، یک سفارش و یک فاکتور.
۴. در پرونده دیگری چک را وصول کنید؛ تأیید معتبر نباید لغو شود. با کاربر تولید و فروش فاقد مجوز مشاهده فاکتور، اطلاعات مالی را بررسی کنید (نباید نمایش داده شوند).
۵. ثبت سند با ۱۱ محصول یا ردیف تکراری باید متوقف شود. سند ۱۰ محصول متمایز و تخفیف مبلغی مستقل باید قابل ثبت باشد.

## باقی‌مانده
برگشت وجوه قبلاً وصول‌شده، سقف ۵۰ رکورد پرداخت شامل سوابق، اصلاحیه/ابطال سند صادرشده، حسابداری دفتر کل و سامانه مؤدیان، هشدار لحظه‌ای و سیاست توقف/ادامه تولید یا ارسال فیزیکی پس از برگشت چک هنوز کامل نشده‌اند. این بسته را به معنی آمادگی بهره‌برداری مالی واقعی تلقی نکنید. تست عملی زنجیره تا ارسال و کیت نیز همچنان لازم است. مرحله بعد پس از تأیید: ۵، درخواست تولید مازاد مستقل از فروش و مشتری.


---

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


## الحاقیه ۵B-1

# Sahand ERP — Sales Phase 5B-1 / آزادسازی مستقل تولید مازاد با پوشش کامل مواد
تاریخ: ۵ دسامبر ۲۰۲۶

## مبنا و وضعیت
مرحله ۵A در محیط کاربر با ۱۰۳ migration، Prisma validate/generate، TypeScript، ESLint و ۵۳۷ تست موفق تأیید شد. این بسته فقط تغییرات ۵B-1 را شامل می‌شود. در محیط ساخت ۵۴۴ تست منتخب (۵۳۷ قبلی + ۷ جدید) موفق بودند؛ پس از اصلاح نهایی متن و کنترل‌های فهرست، ۱۷ تست مستقیم دوباره موفق شدند. TypeScript مستقل policy با strict موفق بود. وابستگی‌های کامل، Prisma Client و دیتابیس زنده در محیط ساخت وجود ندارد؛ validate/generate/tsc/eslint و پذیرش واقعی باید در پروژه محلی انجام شوند. تست تراکنش سرویس با mock است؛ آزمون rollback واقعی روی PostgreSQL آزمایشی ضروری است.

## گردش و مجوز
فروش درخواست می‌دهد، تولید طبق ۵A تقاضا را تأیید می‌کند. در تولید > درخواست‌های تولید مازاد، درخواست مصوب دارای دکمه آزادسازی است. مجوزهای ALL: production.work_order.view، production.stock_production_request.view، items.items.view، warehouse.stock.view، production.work_order.create، production.stock_production_request.approve (جدید). مجوز approve از مسیر سیاست موجود تصمیم تجاری به مجوز صریح نیاز دارد؛ هیچ grant خودکاری ثبت نمی‌شود. مجوز بررسی تقاضای ۵A مستقل باقی می‌ماند. ثبت‌کننده فروش نمی‌تواند آزادسازی انجام دهد. مسئول بررسی تقاضا در صورت داشتن مجوز آزادسازی نیز می‌تواند آزاد کند.

فرم نیاز مواد واقعی BOM و تعداد کیت را نشان می‌دهد، نه موجودی تأییدشده. مسئول مجاز محل برداشت فعال، تحویل‌گیرنده فعال با مسئولیت سازمانی و مجوز تولید، بازه شروع/پایان برنامه‌ریزی و توضیح را انتخاب می‌کند. بازه ورودی برنامه‌ریزی است، نه baseline مصوب APS. در لحظه ثبت مجوزها، وضعیت و نسخه درخواست، سابقه تأیید، محصول فعال و نسخه‌های BOM و routing دوباره کنترل می‌شوند. نسخه فنی تغییرکرده مسدود می‌شود (بازگشایی درخواست هنوز ساخته نشده). تعداد حداکثر ۲۰۰۰، ۲۰ کیت و ۲۰۰ ردیف نیاز مواد مطابق محدودیت موجود.

در تراکنش Serializable، نسخه درخواست افزایش می‌یابد، یک WorkOrder واقعی RELEASED با stockProductionRequestId یکتا و snapshot فنی ایجاد می‌شود؛ salesOrderLineId خالی است. با prepareKitInTransaction فعلی، تمام کیت‌ها و رزروهای کامل ایجاد می‌شوند و AuditLog در همان تراکنش ثبت می‌شود. کسری حتی یک کیت، خطای ثبت یا تداخل موجب rollback تمام عملیات است. خروج فیزیکی، پذیرش QR، برنامه‌ریزی APS، اجرای تولید، کنترل کیفیت و رسید انبار همان مکانیزم‌های موجودند و در این بسته بازنویسی نشده‌اند. برای تأیید عملی باید دستور جدید در APS/انبار دیده شود و گردش رسید محصول بررسی شود. فروش و تولید شماره و وضعیت دستور را در درخواست می‌بینند؛ وضعیت فیزیکی از وجود دستور استنتاج نمی‌شود. دستور جدید از طریق رابطه یکتا و کنترل عدم وجود هم‌زمان مرجع فروش، از فروش جداست. هیچ مشتری، سفارش فروش، پیش‌فاکتور، فاکتور، پرداخت یا درخواست خرید ساخته نمی‌شود.

## نصب
سرور را متوقف کنید و از سورس و دیتابیس پشتیبان معتبر بگیرید. فایل‌ها را دستی با حفظ مسیر کپی کنید. فقط migration 20261205090000_stock_production_release باید pending باشد. تعداد migration ها ۱۰۴. در صورت خطا ادامه ندهید. seed/reset/install لازم نیست.

```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npx tsc --noEmit
npx eslint 'modules/sales/stock-production-request-policy.ts' 'modules/sales/stock-production-request-service.ts' 'modules/sales/stock-production-release-service.ts' 'app/(erp)/sales/stock-requests' 'app/(erp)/production/stock-requests' 'prisma/seed.ts' 'tests/sales-stock-production-request.test.cjs' 'tests/sales-stock-production-release.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/sales-stock-production-release.test.cjs tests/sales-stock-production-request.test.cjs tests/sales-invoice-release.test.cjs tests/sales-final-invoice.test.cjs tests/accounting-quotation-settlement.test.cjs tests/sales-quotation-document.test.cjs tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs
```

## UAT (روی دیتابیس آزمایشی)
۱. درخواست مستقل ۲۵۰ عدد با BOM معتبر و موجودی کافی ثبت و تأیید شود. کاربر مجاز دیگری غیر از ثبت‌کننده، بازه و محل و تحویل‌گیرنده را تعیین کند؛ یک دستور و سه کیت ۱۰۰/۱۰۰/۵۰ با رزرو دقیق ضایعات ایجاد شود؛ موجودی فیزیکی تغییر نکند.
۲. تلاش دوباره، مجوز ناکافی، نسخه قدیمی، محصول یا BOM تغییرکرده و کسری مواد پس از رزرو کیت اول را امتحان کنید؛ هیچ دستور یا رزرو جدید ناقص نماند.
۳. دستور در APS و نمای تولید بررسی شود، مراحل موجود تحویل مواد، تولید، کنترل کیفیت و رسید محصول انجام شوند؛ محصول فقط بعد از تأیید انبار/کیفیت مطابق موتور موجود وارد موجودی آزاد شود. کاربر فروش نباید با این مجوزها به داده‌های داخلی تولید غیرمجاز دسترسی پیدا کند.

## باقی‌مانده
۵B-2: تأمین کسری برای تولید مازاد نیاز به تغییر منشأ ProductionSupplyRequest دارد؛ این جدول فعلاً FK اجباری به SalesProductionRelease دارد و خوانندگان خرید/پیش‌بینی/پیشرفت به فروش وابسته‌اند. نباید سفارش یا مشتری صوری ساخت. در ۵B-1 به‌عمد کسری آزادسازی نمی‌شود؛ رزرو ناقص، تأمین خودکار، اعلان مدیرعامل و بازگشایی درخواست در ۵B-2 تکمیل شوند. مسیرهای فروش و سفارش‌های تاریخی تغییر نکنند. سپس ۶ QR عمومی SKU و فیش خروج، ۷ توزیع مواد بین اپراتورها و ۸ UAT جامع. UAT فیزیکی پیشین نیز هنوز نهایی نیست. حسابداری دفتر کل، اصلاحیه و استرداد مالی و اعلان لحظه‌ای همچنان خارج از این بسته‌اند.
