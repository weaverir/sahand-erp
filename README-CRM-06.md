# Sahand CRM-06 — فرصت‌ها و قیف فروش

مبنای بسته: سورس بازسازی‌شده CRM-05 و اصلاح TypeScript؛ ۹۶ Migration قبلی. فایل‌ها کامل هستند و باید دستی، با حفظ مسیرها، جایگزین شوند. از فایل‌های مشترک و دیتابیس نسخه پشتیبان تهیه کنید؛ اگر پس از CRM-05 فایل‌های مشترک تغییر کرده‌اند، ابتدا تطبیق دهید و کورکورانه جایگزین نکنید.

## قابلیت‌ها
- مسیر /sales/opportunities و مسیر فرصت‌ها در پرونده مشتری؛ نمایش آمار و کارت‌ها با صفحه‌بندی و فیلتر. ثبت فرصت از پرونده مشتری فعال.
- مراحل اولیه ثابت: فرصت اولیه، مذاکره، پیشنهاد قیمت، در انتظار تصمیم، موفق، ازدست‌رفته. تغییر مرحله دلیل می‌خواهد؛ فرصت بسته غیرقابل ویرایش است. ارقام ریال، صحیح، و تا ۱۵ رقم هستند. تاریخ موعد شمسی در UI و تاریخ مستقل از ساعت در دیتابیس.
- پیش‌بینی وزنی = مجموع مبلغ برآوردی فرصت‌های باز ضربدر احتمال / ۱۰۰، گرد به نزدیک‌ترین ریال؛ بدون بازه زمانی یا ثبت حسابداری. نرخ موفقیت = موفق / (موفق + ازدست‌رفته). آمار فقط محدوده مجاز و در نمای مشتری فقط همان مشتری، مستقل از صفحه و جستجو.
- در زمان بستن موفق، اتصال اختیاری به سفارش ریالی موجود، غیر پیش‌نویس و غیر لغوشده همان مشتری با شماره سفارش و مجوز سراسری مشاهده سفارش. اتصال یکتا است؛ ساخت سفارش، تأیید فروش، رزرو مواد و گردش تولید انجام نمی‌شود. نتیجه موفق مذاکره لزوماً فروش قطعی نیست. ایجاد خودکار سفارش، تنظیم مراحل دلخواه و گزارش مستقل عملکرد کارشناسان در این نسخه پیاده نشده‌اند.
- مجوزهای sales.customer_opportunity.view/create/update مستقل و با customer.view اشتراک محدوده دارند. ALL/OWN/ASSIGNED مجاز؛ DEPARTMENT نامعتبر. دسترسی با مالکیت فعلی مشتری، نه ثبت‌کننده فرصت. فقط دارنده مجوز سراسری sales.sales_order.view اطلاعات سفارش مرتبط را می‌بیند. مجوز جدید به نقش‌های عادی داده نمی‌شود؛ از پنل مجوزها تخصیص دهید. AuditLog در همان تراکنش و کنترل نسخه برای تغییرات؛ هیچ داده قبلی بازنویسی نمی‌شود.

## بررسی پس از کپی
پیش از اعمال Migration از دیتابیس نسخه پشتیبان تهیه کنید و فقط اگر Migration معلق همان 20261203110000_customer_crm_opportunities است ادامه دهید. اگر Migration دیگری معلق است توقف کنید. این نسخه فقط یک Migration افزایشی دارد. Prisma 6.19.3 را حفظ کنید؛ db seed، reset و db push لازم نیست.

```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npx prisma migrate status
npx tsc --noEmit
npx eslint 'modules/sales/customer-opportunity-policy.ts' 'modules/sales/customer-opportunity-service.ts' 'app/(erp)/sales/opportunities' 'app/(erp)/sales/customers/[id]/opportunities' 'app/(erp)/sales/customers/[id]/page.tsx' 'components/layout/erp-shell.tsx' 'prisma/seed.ts' 'tests/customer-opportunity.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs
```

تست‌های متمرکز: ۱۴۶ مورد؛ آزمون‌ها سرویس را با Prisma شبیه‌سازی می‌کنند. بررسی نوع policy با TypeScript مستقل موفق؛ Prisma Client، validate، tsc کل پروژه، ESLint و اجرای دیتابیس و UI در محیط محلی کاربر لازم است (وابستگی‌ها در محیط بررسی موجود نیستند). ثبت فرصت و بستن/پیوند سفارش در محیط آزمایشی به‌صورت عملی بررسی شود.
