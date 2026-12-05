# نصب مرحله ۶B — فیش خروج عمومی انبار

مبنا: ۶A تایید محلی، ۹۸۰/۹۸۰، TypeScript و ESLint بدون خطا، ۱۰۵ migration اعمال شده.

## نصب
سرور را متوقف و از PostgreSQL پشتیبان تهیه کنید. فایل‌های کامل ZIP را در ریشه sahand، با حفظ مسیرها (نه داخل permissions) کپی کنید. هیچ Seed، Reset یا نصب کتابخانه نیاز نیست. فقط migration 20261205110000_warehouse_issue_slips باید pending باشد. تعداد migration بعد از deploy: ۱۰۶. اگر اختلاف یا خطا دیدید ادامه ندهید.

```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npx tsc --noEmit
npx eslint 'modules/warehouse/issue-slip-policy.ts' 'modules/warehouse/issue-slip-service.ts' 'modules/warehouse/issue-slip-print.ts' 'app/(erp)/warehouse/issue-slips' 'app/(erp)/warehouse/page.tsx' 'components/layout/erp-shell.tsx' 'tests/warehouse-issue-slip.test.cjs' --max-warnings 0
node --experimental-transform-types --test tests/warehouse-issue-slip.test.cjs tests/warehouse-item-labels.test.cjs tests/sales-stock-production-release.test.cjs tests/sales-stock-production-request.test.cjs tests/sales-invoice-release.test.cjs tests/sales-final-invoice.test.cjs tests/accounting-quotation-settlement.test.cjs tests/sales-quotation-document.test.cjs tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs tests/production-supply-progress.test.cjs tests/production-supply-purchase.test.cjs tests/production-supply-forecast-service.test.cjs tests/production-supply-preventive-service.test.cjs tests/production-supply-preventive.test.cjs tests/production-aps-supply-scenario.test.cjs tests/sales-production-release.test.cjs tests/supply-purchase-cycle.test.cjs tests/production-supply-conditional-readiness.test.cjs tests/production-aps-service.test.cjs tests/sales-production-release-assessment.test.cjs tests/production-supply-forecast-notification.test.cjs
```

نتیجه مورد انتظار ۹۹۴ تست موفق. در محیط ساخت ۹۹۴ تست منتخب و strict مستقل policy موفق شد؛ TypeScript کامل، Prisma، ESLint، تراکنش واقعی و مرورگر در محیط محلی هنوز بررسی نشده‌اند.

## استفاده
- صفحه انبار > فیش خروج عمومی، /warehouse/issue-slips. مشاهده: هر سه مجوز warehouse.stock.view، items.items.view، warehouse.goods_issue.view با ALL. ثبت: warehouse.goods_issue.create. تأیید قطعی: warehouse.goods_issue.approve صریح و مستقل از ثبت‌کننده. لغو: warehouse.goods_issue.cancel و فقط ثبت‌کننده. چاپ: warehouse.goods_issue.export. تمام کلیدها از seed قبلی هستند؛ هیچ اعطای خودکار مجوز یا تغییر سیستم دسترسی در این بسته وجود ندارد.
- QR نوع کالا را از ۶A اسکن کنید؛ شناسه ثابت Item.id. دوربین داخل سایت فقط با HTTPS معتبر (یا localhost) و مرورگر پشتیبان BarcodeDetector؛ در مرورگرهای بدون آن از اسکنر ورودی یا متن/نشانی QR کپی‌شده استفاده کنید. آزمون واقعی گوشی، به‌خصوص iOS، انجام نشده است. دوربین هنگام یک اسکن موفق، بستن یا خروج از صفحه قطع می‌شود. هیچ تصویر دوربین به سرور ارسال نمی‌شود.
- بچ، محل برداشت و مقدار شمارشی صحیح را انتخاب کنید. حداکثر ۳۰ ردیف، مقدار هر ردیف تا ۹ رقم، تحویل‌گیرنده و علت خروج الزامی. تکرار همان محل/بچ، مقدار قبلی را جایگزین می‌کند؛ افزایش خودکار ندارد. پیش‌نویس تا پیش از ذخیره در حافظه صفحه است. پس از ثبت، سند ثابت است؛ اصلاح با لغو و ثبت فیش جدید. ذخیره با UUID ثابت همان فرم، تکرار عین درخواست را تکرار نمی‌کند.
- فقط RAW_MATERIAL، COMPONENT، PACKAGING، CONSUMABLE با واحد PIECE/BOX/ROLL/SET و بچ APPROVED، مانده AVAILABLE در محل و انبار فعال مجازند. مواد متری/وزنی/حجمی، نیمه‌ساخته و محصولات نهایی از این مسیر خارج نمی‌شوند. رزرو بدون بچ یا ناسازگاری رزرو مانع خروج عمومی است. مقدار آزاد برای همان بچ و محل با کسر رزروهای فعال حساب می‌شود. پیش‌نویس رزرو یا خروج ایجاد نمی‌کند. در تأیید، وضعیت و هویت و مقدار آزاد دوباره بررسی می‌شود؛ تراکنش Serializable، CAS سند و موجودی، StockMovement ISSUE/POSTED و AuditLog اتمیک. شکست هر ردیف کل تراکنش را بازمی‌گرداند. هیچ رزرو، سفارش فروش، کیت یا بسته تغییر نمی‌کند. ثبت قطعی برگشت خودکار ندارد. شماره فیش UUID است؛ شماره‌گذاری رسمی متوالی و حسابداری دفترکل خارج از این بسته.
- نسخه چاپی A4 از لینک جزئیات با مجوز مستقل؛ وضعیت پیش‌نویس/لغو به‌صراحت فاقد اعتبار خروج است؛ چاپ فقط خواندنی، ثبت دوباره ایجاد نمی‌کند.

## آزمون عملی پیشنهادی (فقط دیتابیس آزمایشی)
۱. کالا با ۱۰۰ عدد معتبر و ۶۰ رزرو فعال: خروج ۴۱ رد شود، خروج ۴۰ پیش‌نویس بسازد؛ مانده هنوز ۱۰۰ و رزرو ۶۰. ۲. با ثبت‌کننده تأیید رد شود. با تأییدکننده مستقل ثبت قطعی ۴۰: مانده ۶۰، رزرو ۶۰، یک گردش ISSUE با referenceType WAREHOUSE_GENERAL_ISSUE. ۳. در پیش‌نویس دوم رزرو بعدی ایجاد کنید؛ تأیید نامعتبر رد شود. ۴. دو ردیف، تداخل یا شکست یکی: هیچ کسر ناقص نباشد. ۵. لغو بدون گردش؛ چاپ، QR کیت/بسته، کالا غیرفعال، مجوز OWN یا denied و گوشی واقعی بررسی شوند. ۶. مسیرهای فروش، تولید، رزرو، MRP، APS و کیت‌های قبلی بدون تغییر هستند؛ آزمون یکپارچگی واقعی باقی است.

## ادامه
۶C: خروج جزئی از بسته محصول نهایی با QR اختصاصی بسته و مانده واقعی آن، حفظ رزروهای فروش و ردیابی بچ؛ به‌صورت جداگانه بررسی سازگاری اسکنر iOS و خروج عمومی مواد اندازه‌گیری‌شده. ۷: توزیع مواد بین اپراتورها. ۸: UAT جامع. UAT-01 قبلی هنوز کامل نشده است.
