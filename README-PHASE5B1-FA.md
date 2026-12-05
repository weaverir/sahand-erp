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
