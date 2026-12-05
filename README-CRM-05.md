# Sahand ERP — CRM-05: میز کار پیگیری مشتریان

وضعیت: بسته توسعه و بازبینی کد. قبل از اعمال روی دیتابیس اصلی، فایل‌ها و Migration را بازبینی و از دیتابیس نسخه پشتیبان تهیه کنید.

## هدف

پیگیری‌های فروش از گردش وظایف نامه‌نگاری جدا می‌مانند. وقتی کارشناس در ثبت ارتباط CRM-04 نتیجه «نیازمند پیگیری» را همراه با تاریخ پیگیری انتخاب می‌کند، یک رکورد `CustomerCrmFollowUp` در همان تراکنش ایجاد می‌شود.

- مسئول پیگیری به‌صورت پیش‌فرض همان کارشناس ثبت‌کننده ارتباط است.
- ایجاد Activity و FollowUp اتمیک است؛ اگر ساخت FollowUp یا رویداد آن شکست بخورد، Activity هم commit نمی‌شود.
- فعالیت‌های قدیمی CRM-04 که `outcome=FOLLOW_UP` و `followUpOn` دارند در Migration جدید به‌صورت idempotent به کارتابل منتقل می‌شوند.
- کارتابل `/sales/customers/follow-ups` تقویم ماهانه شمسی، شمارنده معوق/امروز/هفت روز آینده، فهرست صفحه‌بندی‌شده، تاریخچه تغییرات، تغییر موعد، تکمیل و لغو را ارائه می‌کند.
- تاریخ‌ها به‌صورت `DATE` ذخیره می‌شوند؛ ساعت سرور/مرورگر برای موعد روزانه دخالت داده نمی‌شود.
- وضعیت‌های پیگیری: `OPEN`, `COMPLETED`, `CANCELLED`. وضعیت بسته‌شده قابل بازگشایی نیست.
- تغییر موعد برای مشتری غیرفعال ممنوع است؛ بستن پیگیری قدیمی (تکمیل/لغو) مجاز است.
- تغییر وضعیت با `version` و compare-and-set در تراکنش `Serializable` انجام می‌شود. رویداد و AuditLog در همان تراکنش ثبت می‌شوند.
- سوابق تغییر پیگیری append-only هستند؛ امکان حذف رویدادها وجود ندارد.

## مجوزها

دو مجوز مستقل ثبت می‌شوند:

- `sales.customer_followup.view`
- `sales.customer_followup.update`

هر دو با محدوده‌های `ALL`, `OWN`, `ASSIGNED` و با مجوز `sales.customer.view` تقاطع داده می‌شوند. `DEPARTMENT` عمداً پشتیبانی نمی‌شود.

برای مشاهده پیگیری‌ها، مجوز مشاهده مشتری و مجوز مشاهده کارتابل باید محدوده مشترک داشته باشند. برای تغییر، مجوز update نیز باید با محدوده مشاهده و مشتری تقاطع داشته باشد. کاربران غیرسراسری فقط پیگیری‌هایی را می‌بینند که به خودشان تخصیص یافته و مشتری آن‌ها هنوز در محدوده مجازشان است. مدیر دارای `ALL` می‌تواند نمای سراسری داشته باشد.

برای ثبت ارتباط با نتیجه `FOLLOW_UP`، کارشناس باید هم مجوز مشاهده و هم مجوز update کارتابل را در محدوده همان مشتری داشته باشد. در غیر این صورت گزینه FOLLOW_UP در فرم نمایش داده نمی‌شود و سرویس سمت سرور نیز ثبت را رد می‌کند.

Migration فقط Permissionها را ثبت می‌کند و به نقش‌های عادی مجوزی اعطا نمی‌کند. برای کاربران/نقش‌های موردنظر، دسترسی‌ها را در پنل مجوزها با محدوده مناسب تنظیم کنید. از اجرای `prisma db seed` روی دیتابیس اصلی برای این مرحله استفاده نکنید.

## محدوده و موارد خارج از این مرحله

- این کارتابل مستقل از `OfficeTask` و `correspondence.task.*` است؛ گردش وظایف نامه‌نگاری، وضعیت نامه‌ها و وظایف مدیریتی تغییر نمی‌کنند.
- در این نسخه پیگیری‌ها از Activity ساخته می‌شوند؛ ایجاد دستی پیگیری مستقل بدون ثبت ارتباط در محدوده CRM-05 نیست.
- اعلان لحظه‌ای/Push برای موعدها و زمان‌بندی خودکار اعلان‌ها در CRM-08 انجام می‌شود. CRM-05 کارتابل و تقویم یادآوری را فراهم می‌کند.
- این مرحله سفارش، پیش‌فاکتور، تولید، انبار یا موتور عمومی مجوز را تغییر نمی‌دهد.

## فهرست فایل‌ها

تمام فایل‌ها با مسیر نسبی پروژه در ZIP قرار گرفته‌اند. فایل‌های زیر جایگزین کامل هستند و بقیه فایل‌ها جدیدند:

### جایگزینی کامل

- `prisma/schema.prisma`
- `prisma/seed.ts`
- `components/layout/erp-shell.tsx`
- `modules/sales/customer-activity-service.ts`
- `app/(erp)/sales/customers/[id]/activities/page.tsx`
- `app/(erp)/sales/customers/[id]/activities/activity-form.tsx`
- `tests/customer-activity.test.cjs`

### فایل‌های جدید

- `prisma/migrations/20261203100000_customer_crm_followups/migration.sql`
- `modules/sales/customer-follow-up-policy.ts`
- `modules/sales/customer-follow-up-service.ts`
- `app/(erp)/sales/customers/follow-ups/page.tsx`
- `app/(erp)/sales/customers/follow-ups/actions.ts`
- `app/(erp)/sales/customers/follow-ups/follow-up-controls.tsx`
- `tests/customer-follow-up.test.cjs`

## روش اعمال دستی

1. از فایل‌های جایگزین‌شونده نسخه پشتیبان بگیرید.
2. محتویات پوشه `Sahand-CRM-05-package` را با حفظ ساختار مسیرها در ریشه پروژه کپی کنید.
3. قبل از Migration، از دیتابیس `sahand_erp` نسخه پشتیبان بگیرید.
4. ابتدا `prisma validate` و `prisma migrate status` را اجرا کنید. با توجه به وضعیت تأییدشده CRM-04، انتظار می‌رود فقط `20261203100000_customer_crm_followups` معلق باشد. اگر Migration دیگری هم معلق بود، deploy را اجرا نکنید و خروجی را بررسی کنید.
5. پس از تأیید، `prisma migrate deploy` و سپس `prisma generate` را اجرا کنید.
6. TypeScript، ESLint و تست‌های یکپارچه CRM را اجرا کنید.

## دستورات یکپارچه Windows PowerShell 5.1

پس از تهیه نسخه پشتیبان و اطمینان از اینکه تنها Migration معلق همان CRM-05 است، همه دستورات زیر را در یک نوبت از ریشه پروژه اجرا کنید:

```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npx prisma migrate status
npx tsc --noEmit
npx eslint 'modules/sales/customer-activity-service.ts' 'modules/sales/customer-follow-up-policy.ts' 'modules/sales/customer-follow-up-service.ts' 'app/(erp)/sales/customers/[id]/activities' 'app/(erp)/sales/customers/follow-ups' 'components/layout/erp-shell.tsx' 'prisma/seed.ts' 'tests/customer-activity.test.cjs' 'tests/customer-follow-up.test.cjs'
node --experimental-strip-types --test tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/erp-shell-navigation.test.cjs
```

این بلوک شامل `migrate deploy` است؛ فقط پس از تهیه Backup و بررسی وضعیت Migration آن را اجرا کنید. `prisma db seed`, `db push`, `migrate reset` یا حذف داده لازم نیست.

## تست‌های اجراشده هنگام ساخت بسته

- 131/131 تست متمرکز CRM و ناوبری در harness مبتنی بر TypeScript transpile و mock سرویس‌ها موفق شدند.
- این نتیجه معادل `npx tsc --noEmit` کامل، ESLint محلی، `prisma validate`، اجرای Migration روی PostgreSQL یا UAT مرورگر نیست. این موارد باید روی محیط Windows پروژه تأیید شوند.
