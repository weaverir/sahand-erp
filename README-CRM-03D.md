# Sahand CRM-03D — نوع مشتری، دسته‌بندی، برچسب و فیلتر مشتریان راکد

این بسته برای نسخه Sahand ERP ارسال‌شده در 2026-12-03 و پس از CRM-03C آماده شده است. این بسته **نصب‌کننده یا اسکریپت کپی ندارد**؛ فایل‌ها را دستی و با حفظ مسیرها در پروژه جایگزین/اضافه کنید.

## امکانات

- نوع مشتری: `UNSPECIFIED`، `INDIVIDUAL` و `COMPANY`.
- هر مشتری یک دسته‌بندی اصلی و حداکثر ۲۰ برچسب دارد.
- مدیریت دسته‌ها و برچسب‌ها: ایجاد، تغییر نام/توضیحات/رنگ و غیرفعال‌سازی.
- غیرفعال‌سازی دسته یا برچسب، سوابق قبلی را حذف نمی‌کند؛ حذف فیزیکی در UI ارائه نشده است.
- صفحه طبقه‌بندی در پرونده هر مشتری با نمایش فقط‌خواندنی برای کاربر فاقد مجوز تغییر.
- فیلتر بانک مشتریان بر اساس نوع، دسته و برچسب.
- فیلتر «بدون سفارش معتبر در ۳۰/۶۰/۹۰/۱۸۰/۳۶۵/۷۳۰ روز گذشته».
- فیلتر زمانی فقط سفارش‌های `CONFIRMED`، `IN_PRODUCTION`، `PARTIALLY_DELIVERED`، `DELIVERED` و `DISPATCHED` را معتبر می‌داند؛ `DRAFT` و `CANCELLED` را نادیده می‌گیرد.
- این فیلتر فقط سابقه سفارش را بررسی می‌کند و **به معنی نبود تماس یا تعامل CRM نیست**؛ ثبت فعالیت‌های ارتباطی در CRM-04 انجام می‌شود.
- ثبت تاریخچه تغییرات طبقه‌بندی در `AuditLog` و کنترل ویرایش هم‌زمان با revision.
- داده‌های طبقه‌بندی در مدل مستقل CRM نگهداری می‌شوند؛ اطلاعات تجاری Customer، سفارش‌ها و پیش‌فاکتورها تغییر نمی‌کنند.

## مجوزها

دو مجوز جدید در Migration ثبت می‌شوند؛ Migration آن‌ها را به نقش‌های عادی اعطا نمی‌کند:

- `sales.customer.classify`: تغییر نوع، دسته و برچسب مشتری. محدوده مؤثر از اشتراک محدوده این مجوز با `sales.customer.view` به دست می‌آید؛ `ALL`، `OWN` و `ASSIGNED` پشتیبانی می‌شوند. `DEPARTMENT` عمداً پشتیبانی نمی‌شود.
- `sales.customer.classification.manage`: مدیریت فهرست دسته‌ها و برچسب‌ها؛ فقط محدوده `ALL` پذیرفته می‌شود.

برای فیلتر مشتریان بدون سفارش اخیر، کاربر باید `sales.sales_order.view` با محدوده `ALL` داشته باشد. مدیر سیستم طبق رفتار فعلی موتور مجوز، مجوزهای غیرتصمیمی را با محدوده ALL دریافت می‌کند. نقش‌های عادی باید از پنل مجوزها به‌صورت صریح تنظیم شوند.

## حفظ داده‌های قبلی

- برای مشتریان فعلی رکورد طبقه‌بندی به‌صورت انبوه ساخته نمی‌شود.
- مشتری بدون رکورد طبقه‌بندی در UI با نوع «نامشخص» دیده می‌شود.
- دسته یا برچسب غیرفعال‌شده در سوابق قبلی باقی می‌ماند و قابل مشاهده است؛ تخصیص جدید آن مجاز نیست.
- هیچ سفارش، پیش‌فاکتور، مشتری، مسئولیت CRM یا اشتراک مشتری حذف یا بازنویسی نمی‌شود.

## فایل‌هایی که باید دستی کپی شوند

فایل‌های زیر از ZIP با همان مسیر به ریشه پروژه کپی شوند:

### جایگزینی کامل فایل‌های موجود

- `prisma/schema.prisma`
- `prisma/seed.ts`
- `modules/sales/customer-directory-policy.ts`
- `modules/sales/customer-directory-service.ts`
- `app/(erp)/sales/customers/page.tsx`
- `app/(erp)/sales/customers/[id]/page.tsx`
- `tests/customer-directory.test.cjs`

### فایل‌های جدید

- `prisma/migrations/20261203080000_customer_crm_classification/migration.sql`
- `modules/sales/customer-classification-policy.ts`
- `modules/sales/customer-classification-service.ts`
- `app/(erp)/sales/customers/[id]/classification/page.tsx`
- `app/(erp)/sales/customers/[id]/classification/actions.ts`
- `app/(erp)/sales/customers/[id]/classification/classification-form.tsx`
- `app/(erp)/sales/customers/classification/catalog/page.tsx`
- `app/(erp)/sales/customers/classification/catalog/actions.ts`
- `app/(erp)/sales/customers/classification/catalog/catalog-manager.tsx`
- `tests/customer-classification.test.cjs`

## ترتیب بررسی و اعمال

ابتدا پس از کپی فایل‌ها:

```powershell
npx prisma validate
```

وضعیت Migration را بررسی کنید:

```powershell
npx prisma migrate status
```

اگر تنها Migration جدید `20261203080000_customer_crm_classification` معلق است، اعمال کنید:

```powershell
npx prisma migrate deploy
```

سپس:

```powershell
npx prisma generate
npx tsc --noEmit
```

ESLint:

```powershell
npx eslint 'modules/sales/customer-classification-policy.ts' 'modules/sales/customer-classification-service.ts' 'modules/sales/customer-directory-policy.ts' 'modules/sales/customer-directory-service.ts' 'app/(erp)/sales/customers' 'tests/customer-directory.test.cjs'
```

تست‌های CRM:

```powershell
node --experimental-strip-types --test tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs
```

سپس سایت را اجرا کنید:

```powershell
npm run dev
```

## مسیرهای جدید

- پرونده مشتری: `/sales/customers/[id]/classification`
- مدیریت دسته‌ها و برچسب‌ها: `/sales/customers/classification/catalog`
- فیلترها در بانک مشتریان: `/sales/customers`

## وضعیت تست در محیط آماده‌سازی

- 469 تست منتخب CRM، فروش، یکپارچگی سفارش، تولید، اعلان و انبار: موفق.
- 33 تست متمرکز طبقه‌بندی و بانک مشتریان: موفق.
- فایل‌های TypeScript/TSX جدید با TypeScript transpile parser از نظر syntax بررسی شده‌اند.
- TypeScript کامل، ESLint واقعی، `prisma validate` و `prisma generate` در این محیط اجرا نشده‌اند؛ به دلیل نبود `node_modules` و Prisma Client تولیدشده در آرشیو سبک. این بررسی‌ها باید پس از کپی در سیستم توسعه انجام شوند.
- Migration در دیتابیس واقعی اجرا نشده است.
