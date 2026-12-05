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
