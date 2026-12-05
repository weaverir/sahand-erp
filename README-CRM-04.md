# CRM-04 — ارتباطات مشتریان (هسته ثبت و تاریخچه)

مبنا: آرشیو سورس 20261203-074121 به همراه تغییرات تا CRM-03D. فایل‌های بسته CRM-03D با نسخه کاری مقایسه شده‌اند. هیچ اسکریپت نصب یا کپی وجود ندارد. فقط فایل‌های فهرست زیر را با حفظ مسیر در ریشه پروژه کپی کنید. قبل از جایگزینی سه فایل موجود، از آن‌ها نسخه پشتیبان بگیرید؛ اگر پس از CRM-03D تغییر دیگری روی آن‌ها اعمال شده، بدون بررسی جایگزین نکنید.

## مراحل محلی

1. `npx prisma validate` و `npx prisma migrate status`؛ انتظار: 95 migration و تنها migration جدید 20261203090000_customer_crm_activity معلق باشد.
2. بعد از پشتیبان‌گیری دیتابیس، `npx prisma migrate deploy` و `npx prisma generate`.
3. `npx tsc --noEmit`
4. `npx eslint 'modules/sales/customer-activity-policy.ts' 'modules/sales/customer-activity-service.ts' 'app/(erp)/sales/customers/[id]/activities' 'app/(erp)/sales/customers/[id]/page.tsx' 'prisma/seed.ts' 'tests/customer-activity.test.cjs'`
5. `node --experimental-strip-types --test tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs`
6. در مدیریت مجوزها، دو کلید sales.customer_activity.view و sales.customer_activity.create را با محدوده موردنیاز اختصاص دهید. مجوز view مشتری نیز الزامی است. مالکیت به‌تنهایی مجوز نیست. هیچ نقش عادی خودکار مجوز دریافت نمی‌کند. از seed روی دیتابیس اصلی استفاده نکنید.
7. اجرای سایت، بانک مشتریان، پرونده مشتری، ارتباطات و پیگیری‌ها؛ آزمایش با کاربر OWN و ASSIGNED، مشتری غیرمجاز و مشتری غیرفعال.

## رفتار

- سوابق append-only هستند؛ امکان حذف و ویرایش در این نسخه ندارند. برای اصلاح، یادداشت تکمیلی ثبت شود.
- زمان وقوع بر اساس ساعت تهران و تاریخ انتخاب‌شده از تقویم شمسی است. تاریخ‌های 2023 به بعد پذیرفته می‌شوند؛ زمان وقوع آینده ممنوع است. تاریخ پیگیری یک تاریخ روزانه است نه موعد ساعت‌دار. پیگیری برای نتیجه FOLLOW_UP اجباری است.
- نمایش 25 رویداد در هر صفحه و آخرین ارتباط در پرونده. مجوزها با محدوده دسترسی به مشتری تقاطع داده می‌شوند. مشتری غیرفعال فقط خواندنی است. شناسه یکتای درخواست مانع ثبت دوباره همان ارسال می‌شود. در صورت رقابت DB خطای امن 409 بازگردانده می‌شود و می‌توان همان درخواست را دوباره فرستاد.
- مدل مستقل است؛ سفارش، انبار، تولید و موتور عمومی مجوز دست‌نخورده هستند. FKهای Restrict از حذف فیزیکی مشتری یا ثبت‌کننده دارای سابقه جلوگیری می‌کنند.
- تاریخ پیگیری هنوز وظیفه یا اعلان نمی‌سازد. گزارش تجمیعی کارشناسان، آخرین تماس در جدول بانک مشتریان، فیلتر رکود مبتنی بر تماس و اتوماسیون/تقویم سراسری در این بسته نیستند.

## تست‌ها

110/110 تست CRM (93 قبلی و 17 جدید)، 340/340 رگرسیون منتخب شامل crm-catalog, crm-order-integration, crm-server-client, erp-shell-navigation, sales-order-workspace-ui, sales-production-intake, sales-production-release, sales-schedule-notification.
تست‌ها مبتنی بر سرویس شبیه‌سازی‌شده و بررسی syntax هستند. وابستگی‌های نصب‌شده پروژه در آرشیو نیستند؛ Prisma validate/generate، typecheck کامل، eslint، migration PostgreSQL و UAT مرورگر در محیط بررسی اجرا نشده‌اند. همه باید محلی تأیید شوند.

## فهرست فایل‌ها

- `prisma/schema.prisma` — جایگزینی کامل؛ SHA256 نسخه مبنا: `a99ac4aa71024cc634ecf7272f0beb02706eb900b9c8b27b88cb02bebc71485b`
- `prisma/seed.ts` — جایگزینی کامل؛ SHA256 نسخه مبنا: `cccd93adeedb2289626304d1b76983905a92bdca784da962ed3cda7360f646f4`
- `prisma/migrations/20261203090000_customer_crm_activity/migration.sql` — جدید
- `modules/sales/customer-activity-policy.ts` — جدید
- `modules/sales/customer-activity-service.ts` — جدید
- `app/(erp)/sales/customers/[id]/page.tsx` — جایگزینی کامل؛ SHA256 نسخه مبنا: `b79e5aa6ebd4c889dbb1ee2b396da73638e8119e3c1f1e4c3531766343ca813f`
- `app/(erp)/sales/customers/[id]/activities/actions.ts` — جدید
- `app/(erp)/sales/customers/[id]/activities/activity-form.tsx` — جدید
- `app/(erp)/sales/customers/[id]/activities/page.tsx` — جدید
- `tests/customer-activity.test.cjs` — جدید
