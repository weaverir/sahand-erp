# مرحله ۵B-2B — پیش‌بینی مشترک تأمین و سناریوی مشروط APS

مبنا: ۵B-2A با اصلاحیه Navigation-Fix. در ویندوز، ۱۰۵ migration اعمال شده، Prisma و TypeScript موفق، ۸۷۸ تست قبلی و ۱۵۶ تست اصلاحیه موفق و ESLint بدون هشدار.

## نصب و تست
سرور را ببندید و فایل‌های کامل ZIP را با حفظ مسیرها جایگزین کنید. هیچ migration یا schema جدید، Seed، Reset، مجوز یا کتابخانه جدیدی وجود ندارد. در صورت خطا در هر دستور ادامه ندهید. PowerShell 5.1 خودکار در خطا متوقف نمی‌شود.

```powershell
npx tsc --noEmit
npx eslint 'modules/warehouse/production-supply-progress-policy.ts' 'modules/warehouse/preventive-mrp-evidence.ts' 'modules/warehouse/conditional-supply-policy.ts' 'modules/warehouse/preventive-mrp-reader.ts' 'modules/warehouse/preventive-mrp-service.ts' 'modules/production/aps-supply-scenario-policy.ts' 'app/(erp)/production/aps/supply/page.tsx' 'components/production/conditional-supply-readiness.tsx' 'app/(erp)/warehouse/production-supply/[requestId]/page.tsx' 'tests/production-supply-preventive-service.test.cjs' 'tests/production-aps-supply-scenario.test.cjs' --max-warnings 0
node --experimental-transform-types --test tests/sales-stock-production-release.test.cjs tests/sales-stock-production-request.test.cjs tests/sales-invoice-release.test.cjs tests/sales-final-invoice.test.cjs tests/accounting-quotation-settlement.test.cjs tests/sales-quotation-document.test.cjs tests/sales-quotation-draft.test.cjs tests/sales-product-request.test.cjs tests/production-shell-navigation.test.cjs tests/sales-production-visibility.test.cjs tests/sales-product-catalog.test.cjs tests/stock-availability-policy.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs tests/warehouse-query-policy.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-workspace-ux.test.cjs tests/mrp-db-snapshot.test.cjs tests/material-kit-policy.test.cjs tests/material-kit-plan.test.cjs tests/material-kit-top-up.test.cjs tests/production-aps-sipe-dashboard.test.cjs tests/production-aps-deviation.test.cjs tests/production-operation-standard-capacity.test.cjs tests/sales-production-timeline.test.cjs tests/sales-production-intake.test.cjs tests/sales-order-workspace-ui.test.cjs tests/production-supply-progress.test.cjs tests/production-supply-purchase.test.cjs tests/production-supply-forecast-service.test.cjs tests/production-supply-preventive-service.test.cjs tests/production-supply-preventive.test.cjs tests/production-aps-supply-scenario.test.cjs tests/sales-production-release.test.cjs tests/supply-purchase-cycle.test.cjs tests/production-supply-conditional-readiness.test.cjs tests/production-aps-service.test.cjs tests/sales-production-release-assessment.test.cjs tests/production-supply-forecast-notification.test.cjs
```

نتیجه مورد انتظار: ۹۷۳ تست موفق. در محیط ساخت همین مجموعه با Node 22.16.0 و پرچم experimental-transform-types اجرا شد: ۹۷۳ موفق، صفر خطا یا skip. ۸ تست جدید و چهار مجموعه رگرسیون اضافی نسبت به دستور بسته ۵B-2A. strict TypeScript مستقل چهار فایل policy و بررسی نحوی پنج فایل TS/TSX موفق. به علت نبود node_modules و Prisma Client کامل در محیط ساخت، TypeScript کامل، ESLint محلی و UAT واقعی هنوز نیازمند تأیید هستند.

## مکانیزم
- در snapshot مشترک، تمام دستورات فعال فروش و مستقل از یک موجودی معتبر به تفکیک ماده و محل استفاده می‌کنند. رزرو معتبر پیش از مصرف آزاد کسر می‌شود و دوباره در مانده تقاضا محاسبه نمی‌شود. حواله قطعی و مواد رزروشده نیز از تقاضای مانده تفکیک می‌شوند. خرید در جریان موجودی قطعی نیست.
- منشأ تولید مازاد با stockProductionRequestId، تأیید مستقل، AuditLog، هویت دستور ساخت و BOM/مسیر مصوب احراز می‌شود. هیچ سفارش فروش صوری ایجاد یا به شناسه فروش تبدیل نمی‌شود. سابقه ۵B-1 فقط در صورت احراز قرارداد تاریخی FULL و شواهد تصویب و آزادسازی، در حافظه به قالب خواندنی جدید تبدیل می‌شود؛ داده قدیمی تغییر نمی‌کند و پوشش فعلی فقط با کیت و رزرو/حواله معتبر احراز می‌شود.
- مواد فاقد سیاست مقدار/مدت یا شواهد ناسازگار، وضعیت سالم یا تاریخ قطعی دریافت نمی‌کنند. محدودیت‌های قبلی خواندن داده‌ها برقرارند؛ خطای سند منشأ مستقل می‌تواند کل پیش‌بینی را متوقف کند و هشدار بررسی دستی بدهد.
- سناریوی APS به ازای منشأ فروش یا تولید مازاد گروه‌بندی می‌شود. زمان فرضی مواد فقط در سناریوی خواندنی به کار می‌رود و نسخه اجرایی/مصوب، تاریخ تعهد مشتری و تخصیص منابع را تغییر نمی‌دهد.
- مرکز تأمین پیشگیرانه، SIPE، ارزیابی قبل از آزادسازی و کارتابل موجود اعلان مدیرعامل از همین snapshot استفاده می‌کنند؛ منطق مجوزها و اعلان موجود حفظ شده است. اعلان به صورت خوراک موجود هنگام محاسبه/خواندن است، نه سرویس push یا زمان‌بندی پس‌زمینه جدید. سیاست مدیرعامل نگاشت مقدار به مدت است، نه تاریخ دستی کسری.
- هیچ تغییری در موتور عملیاتی رزرو، خرید، QR، خروج و تکمیل کیت، BOM و گردش مالی انجام نشده است.

## UAT در دیتابیس آزمایشی
۱. ماده مشترک در یک محل: موجودی معتبر ۱۷۵، رزرو فروش ۱۰۰ و رزرو تولید مازاد ۲۵. موجودی آزاد معتبر ۵۰ است. اگر مانده نیاز دو منشأ ۱۷۵ و ذخیره اطمینان ۱۰ باشد، با قرار داشتن تمام نیاز در افق و پروفایل معتبر، پیشنهاد ناخالص ۱۳۵ است. هیچ رزرو جدیدی ثبت نشود.
۲. حالت بدون سیاست تأمین برای ماده تولید مازاد تنها: تاریخ پوشش نامشخص و هشدار فقدان سیاست. سپس پروفایل مقدار/مدت معتبر تعریف شود و پنل پیشگیرانه بررسی شود.
۳. یک دستور مستقل قدیمی FULL با کیت و رزرو معتبر، در پیش‌بینی به عنوان منشأ مستقل خوانده شود. با داده نامعتبر در محیط آزمایش، نتیجه سلامت یا تاریخ فرضی منتشر نشود.
۴. /warehouse/production-supply/preventive و /production/aps/supply و کارتابل مدیرعامل را با مجوزهای مجاز باز کنید؛ منشأ مستقل و شماره دستور ساخت درست باشد، تاریخ فرضی مشروط بماند، خرید/موجودی/نسخه مصوب تغییر نکند. کاربران فاقد مجوز مستقل نتوانند به داده دسترسی پیدا کنند.
۵. UAT واقعی QR، گردش فیزیکی مواد، ورود محصول و گردش مالی همچنان لازم است. این بسته آزمون محیط عملیاتی نیست.

## ادامه
پس از تأیید محلی، مرحله ۶: QR عمومی به ازای نوع کالا و فیش خروج، بدون تغییر QR اختصاصی کیت و گردش بسته محصول نهایی. سپس مرحله ۷ توزیع مواد بین اپراتورها و ۸ UAT جامع.
