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
