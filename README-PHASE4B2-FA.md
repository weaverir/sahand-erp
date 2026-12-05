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
