# Sahand CRM-03C — توزیع گروهی مشتریان بدون مسئول

این بسته روی نسخه‌ای ساخته شده که CRM-03B آن نصب شده است.

## امکانات

- صفحه مستقل توزیع گروهی مشتریان: `/sales/customers/assignments/bulk`
- نمایش فقط مشتریان فعال بدون مسئول
- جست‌وجو در نام، کد و شماره تماس و صفحه‌بندی ۲۵تایی
- انتخاب حداکثر ۲۵ مشتری در هر عملیات
- انتخاب کارشناس فعال ERP که مجوز `sales.customer.view` با محدوده `ALL` یا `OWN` دارد
- الزام مجوز مستقل `sales.customer.view:ALL` و `sales.customer.assign:ALL` برای مدیر توزیع
- تخصیص اتمیک در یک تراکنش Serializable
- بررسی نسخه تخصیص هر مشتری پیش از هر تغییر
- حذف اشتراک قبلی در صورتی که کارشناس مقصد از قبل به‌عنوان کارشناس اشتراکی همان مشتری ثبت شده باشد
- ثبت AuditLog مستقل برای هر مشتری با دلیل عملیات
- عدم تغییر اطلاعات تجاری مشتری، سفارش‌ها، پیش‌فاکتورها یا مجوزهای عمومی
- حذف import بلااستفاده از customer-directory-service.ts برای رفع هشدار ESLint مرحله 03B

## نصب

از پوشه اصلی پروژه اجرا شود:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$HOME\Desktop\Sahand-CRM-03C\Install-CRM03C.ps1" -ProjectRoot (Get-Location).Path
```

نصب‌کننده هش فایل‌های مقصد را کنترل می‌کند. در صورت تفاوت فایل‌های موجود با نسخه مبنا، قبل از هر تغییری متوقف می‌شود. از فایل‌های جایگزین‌شده نسخه پشتیبان می‌گیرد و در صورت شکست، آن‌ها را بازمی‌گرداند.

## بررسی پس از نصب

```powershell
npx tsc --noEmit
```

```powershell
npx eslint 'modules/sales/customer-directory-service.ts' 'modules/sales/customer-bulk-assignment-policy.ts' 'modules/sales/customer-bulk-assignment-service.ts' 'app/(erp)/sales/customers/page.tsx' 'app/(erp)/sales/customers/assignments/bulk'
```

```powershell
node --experimental-strip-types --test tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs
```

تست رگرسیون منتخب فروش و ماژول‌های مرتبط:

```powershell
node --experimental-strip-types --test tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/erp-shell-navigation.test.cjs tests/crm-catalog.test.cjs tests/crm-order-integration.test.cjs tests/crm-server-client.test.cjs tests/sales-order-workspace-ui.test.cjs tests/sales-production-intake.test.cjs tests/sales-production-release.test.cjs tests/sales-schedule-notification.test.cjs
```

## دیتابیس

این مرحله از مدل‌های فعلی `CustomerCrmAssignment` و `CustomerCrmShare` استفاده می‌کند.

- هیچ تغییری در `prisma/schema.prisma` ایجاد نشده است.
- Migration جدیدی وجود ندارد.
- هیچ دستور دیتابیسی توسط نصب‌کننده اجرا نمی‌شود.

## محدودیت‌های عمدی

- در هر عملیات حداکثر ۲۵ مشتری انتخاب می‌شود.
- فقط مشتریان فعال و بدون مسئول در صفحه توزیع ظاهر می‌شوند.
- این صفحه فقط برای کاربری قابل مشاهده است که هر دو مجوز سراسری مشاهده و تخصیص مشتری را داشته باشد.
- دسته‌بندی و برچسب‌گذاری مشتریان در مرحله جداگانه انجام می‌شود تا با توزیع مالکیت در یک تغییر پرریسک ترکیب نشود.
