# Sahand ERP — ACC-02 خزانه و مدیریت چک‌ها

## نصب
مبنای این بسته: سورس ارسالی کامل متنی + ACC-01 + ACC-01-Fix1 (تأیید محلی ۳۸۵۰/۳۸۵۰، TSC=0، ESLINT=0، ۱۰۷ مایگریشن). فایل‌های کامل زیر را با حفظ مسیر به صورت دستی جایگزین کنید. فقط روی محیط توسعه تأییدشده، پس از نسخه پشتیبان PostgreSQL، validate / migrate deploy / generate / migrate status / tsc / eslint / CJS regression را اجرا کنید. انتظار ۱۰۸ مایگریشن؛ هیچ reset، seed یا نصب پکیج لازم نیست. هنگام جایگزینی و اجرای مایگریشن، برنامه را متوقف و بعد از generate و بررسی فنی دوباره راه‌اندازی کنید.

## کاربرد
- کارتابل فروش مالی همان /accounting/settlements است. در جزئیات پرونده، پرداخت CHEQUE را با شماره چک، مبلغ، بانک، شعبه، دریافت و سررسید شمسی ثبت کنید. سپس در همان ردیف «ثبت مشخصات و تصاویر چک» را باز کنید؛ شناسه صیادی ۱۶ رقمی، نام صادرکننده، تصاویر روی و پشت چک را تکمیل کنید. فیلدهای هویتی و هر سمت تصویر فقط یک بار قابل ثبت هستند. برای چک‌های قدیمی تکمیل اطلاعات اختیاری و ممکن است. ثبت مجدد همان سمت/شناسه فعال رد می‌شود. هیچ داده پیشین بازنویسی نشده است.
- تصاویر JPEG/PNG هرکدام حداکثر ۳۵۰ کیلوبایت (۳۵۸۴۰۰ بایت) و حداکثر ۱۶ مگاپیکسل، هر ضلع حداکثر ۶۰۰۰ پیکسل؛ کنترل امضا/ابعاد و SHA256 انجام می‌شود، نه تشخیص اصالت چک، استعلام صیاد یا اسکن کامل محتوا. فایل اصلیِ پذیرفته‌شده بدون تغییر بایت در PostgreSQL نگهداری می‌شود، نه public؛ نمایش فقط از مسیر احرازهویت‌شده با مجوز مستقل و بررسی تعلق به پرونده. نسخه پشتیبان دیتابیس باید محرمانه و محافظت‌شده بماند. اصلاح تصویر/هویت ثبت‌شده به فرآیند اصلاح حسابرسی‌شده آینده نیاز دارد؛ بازنویسی/حذف مستقیم ارائه نشده است.
- /accounting/cheques: داشبورد وضعیت واقعی همه چک‌های فروش، فیلترهای نیازمند تعیین تکلیف، واگذارشده، وصول نقدی، برگشتی و همه؛ صفحه‌بندی؛ تاریخ شمسی و هشدارهای سررسید؛ پیوند به پرونده مالی. تاریخچه عملیات هر چک در پرونده (حداکثر ۱۰۰ رویداد اخیر پرونده، با هشدار محدودیت)؛ AuditLog اصلی حفظ می‌شود.
- REGISTERED → CLEARED (وصول واقعی شرکت) یا TRANSFERRED (واگذاری مستقیم با ثبت نام گیرنده و تاریخ ثبت) یا BOUNCED؛ TRANSFERRED → TRANSFERRED_CLEARED (وصول نزد گیرنده، غیرنقدی) یا BOUNCED. VOID فقط برای ردیف ثبت‌شده و پرونده تأییدنشده طبق رفتار قبلی. واگذاری پوشش مالی را حفظ می‌کند اما در collected وارد نمی‌شود. برگشت پس از واگذاری مانند برگشت قبلی، تأیید مالی را اتمیک لغو می‌کند؛ فاکتور تاریخی یا عملیات انبار/تولید خودکار تغییر نمی‌کند. طرف حساب گیرنده فعلاً نام متنی است؛ اتصال به حساب مستقل، تسویه بدهی طرف حساب و سند دفترکل در ACC-03/حسابداری عمومی است. تأیید وصول توسط حسابدار ثبت می‌شود و به بانک متصل نیست.
- اعلان‌های جاری ERP از ۷ روز، ۳ روز، ۱ روز، روز سررسید و بعد از سررسید با تقویم روز مدنی تهران. برای چک واگذارشده نیز تا تعیین تکلیف ادامه دارد. خواندن اعلان در همان مرحله محفوظ است؛ تغییر مرحله/وضعیت کلید اعلان تازه می‌سازد. حداکثر ۵۰ مورد چک در فید و حداکثر ۵۶۰ مورد کل، همراه پرچم محدودیت. فهرست خزانه صفحه‌بندی مستقل دارد. اعلان درون ERP از طریق مکانیزم SSE/poll فعلی است؛ پیامک/Push خارج از ERP ندارد؛ تاریخچه عمومی اعلان‌ها بدون تغییر.

## مجوزها (ALL و اعطای صریح؛ ثبت Migration هیچ تخصیص خودکاری ندارد)
- accounting.sales_settlement.view: پیش‌نیاز مشاهده پرونده مالی و خزانه.
- accounting.sales_settlement.create/update/approve: مجوزهای قبلی، حفظ شده‌اند.
- accounting.cheque.view: مشاهده خزانه.
- accounting.cheque.transfer: واگذاری، ثبت وصول یا برگشت چک واگذارشده (همراه settlement.update و settlement.view).
- accounting.cheque.evidence: ثبت مشخصات و تصاویر (همراه settlement.view).
- accounting.cheque.image_view: مشاهده تصاویر (همراه settlement.view).
- accounting.notification.receive: اعلان سررسید (همراه cheque.view و settlement.view).
مدیر سیستم فقط با اعطای صریح دسترسی مالی دارد. دسترسی فروش به جزئیات مالی و تصاویر گسترش نیافته است.

## آزمون‌ها
۲۲۳ تست هدفمند موفق (۱۴ مجموعه مرتبط). ۱۹ فایل TS/TSX/CJS تبدیل سینتکس موفق؛ strict tsc مستقل policy موفق. در این محیط node_modules پروژه، Prisma Client تولیدشده، PostgreSQL عملیاتی و فایل‌های سنگین در دسترس نبودند؛ رگرسیون کامل، Prisma validate/migrate، TSC و ESLint واقعی کل پروژه و بررسی مرورگر انجام نشده‌اند. این بسته قبل از پذیرش عملیاتی باید روی سیستم کاربر تأیید شود. آزمون عملیاتی با چک‌های ساختگی/تصویر آزمایشی در دیتابیس ایزوله، نه تصاویر یا تراکنش واقعی. هیچ داده‌ای در دیتابیس کاربر دست‌کاری نشده است.

## فایل‌های کامل
- app/(erp)/accounting/cheques/page.tsx
- app/(erp)/accounting/page.tsx
- app/(erp)/accounting/settlements/[id]/decision-form.tsx
- app/(erp)/accounting/settlements/[id]/evidence-form.tsx
- app/(erp)/accounting/settlements/[id]/page.tsx
- app/(erp)/accounting/settlements/[id]/payment-form.tsx
- app/(erp)/accounting/settlements/actions.ts
- app/api/accounting/cheques/[quotationId]/[paymentId]/[side]/route.ts
- components/layout/erp-shell.tsx
- components/notifications/notification-bell.tsx
- modules/accounting/quotation-settlement-policy.ts
- modules/accounting/quotation-settlement-service.ts
- modules/notifications/policy.ts
- modules/notifications/service.ts
- modules/permissions/access-control.ts
- prisma/migrations/20261205130000_accounting_cheque_treasury/migration.sql
- prisma/schema.prisma
- prisma/seed.ts
- tests/accounting-quotation-settlement.test.cjs
- tests/notification-center.test.cjs
- tests/personal-exceptional-shifts.test.cjs
