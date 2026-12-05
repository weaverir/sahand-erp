# Sahand ERP — مرحله ۱A: کاتالوگ محصولات نهایی برای فروش

**تاریخ:** ۳ دسامبر ۲۰۲۶  
**نوع بسته:** افزایشی، فقط‌خواندنی، بدون Migration  
**مبنای خط مبنا:** سورس CRM-06 با ۹۷ Migration

## محدوده این مرحله

این مرحله فقط یک کاتالوگ خواندنی در فضای فروش اضافه می‌کند:

- نمایش کالاهای فعال از نوع `FINISHED_GOOD`.
- جست‌وجو بر اساس کد کالا و نام محصول.
- نمایش مشخصات فنی ثبت‌شده در `ProductProfile`.
- نمایش فقط BOM تأییدشده و مؤثر در تاریخ جاری.
- نمایش فقط مسیر تولید دارای وضعیت `APPROVED`.
- نمایش وضعیت فنی محصول؛ اگر BOM یا مسیر ناقص، غایب یا مبهم باشد، به‌صورت هشدار نشان داده می‌شود و نسخه‌ای به‌صورت حدسی انتخاب نمی‌شود.
- نمایش جزئیات BOM و مراحل مسیر تولید در بخش‌های بازشونده.
- صفحه‌بندی با ۲۴ محصول در هر صفحه.
- افزودن پیوند کاتالوگ به منوی فروش و کارت صفحه اصلی فروش.

## نکته مهم درباره BOM و کیت ۱۰۰تایی

مقدار BOM در مدل فعلی به‌ازای یک واحد پایه محصول ذخیره می‌شود. موتور فعلی تولید مقدار موردنیاز را برای هر کیت حداکثر ۱۰۰ محصولی با لحاظ ضایعات مصوب محاسبه می‌کند. این بسته فقط مقدار پایه و درصد ضایعات را نمایش می‌دهد و هیچ تغییری در محاسبه، رزرو یا کیت‌های تولید ایجاد نمی‌کند.

## مجوزهای لازم

برای نمایش پیوند و بازکردن صفحه، کاربر فروش باید هر سه مجوز موجود را با محدوده سراسری `ALL` داشته باشد:

- `sales.sales_order.view`
- `items.items.view`
- `production.work_order.view`

مجوز جدید، اعطای خودکار به نقش‌ها یا تغییر نقش‌ها انجام نشده است. اگر پیوند کاتالوگ برای کاربر فروش دیده نمی‌شود، ابتدا این سه مجوز را در پنل دسترسی بررسی کنید.

## فایل‌های بسته و مسیر مقصد

فایل ZIP ساختار مسیر پروژه را حفظ می‌کند. فایل‌های زیر را در پروژه با همان مسیر کپی کنید:

### فایل‌های جدید

- `modules/sales/product-catalog-policy.ts`
- `modules/sales/product-catalog-service.ts`
- `app/(erp)/sales/catalog/page.tsx`
- `components/sales/product-catalog-workspace.tsx`
- `tests/sales-product-catalog.test.cjs`

### فایل‌های جایگزین کامل

- `components/layout/erp-shell.tsx`
- `app/(erp)/sales/page.tsx`

فقط همین دو فایل موجود را کامل جایگزین کنید؛ فایل‌های دیگر پروژه را حذف یا جابه‌جا نکنید.

## تغییرات دیتابیس

- هیچ تغییری در `prisma/schema.prisma` وجود ندارد.
- هیچ Migration جدیدی وجود ندارد.
- `prisma/seed.ts` تغییر نکرده است.
- اجرای `prisma migrate deploy`، `prisma generate`، `db push` یا `db reset` برای این بسته لازم نیست.
- هیچ موجودی، رزرو، سفارش، BOM، فاکتور یا رکورد تولیدی تغییر نمی‌کند.

## تست‌ها

در محیط بررسی بسته:

- ۹ تست جدید مرحله ۱A پاس شدند.
- ۱۴۶ تست قبلی CRM و ناوبری پاس شدند.
- جمع تست‌های متمرکز اجراشده: **۱۵۵ PASS، صفر FAIL**.
- بررسی نحوی TypeScript/TSX فایل‌های تغییرکرده موفق بود.
- فایل policy با TypeScript مستقل و strict بررسی شد.

محیط بررسی فاقد `node_modules` و Prisma Client تولیدشده بود؛ بنابراین `tsc` کامل پروژه و ESLint کامل در این محیط قابل اجرا نبودند. آن دو بررسی باید در پروژه محلی شما با وابستگی‌های نصب‌شده اجرا شوند.

## دستورات بررسی محلی — همه در یک بلوک

پس از کپی فایل‌ها، در PowerShell ریشه پروژه اجرا کنید:

```powershell
npx tsc --noEmit
npx eslint 'modules/sales/product-catalog-policy.ts' 'modules/sales/product-catalog-service.ts' 'app/(erp)/sales/catalog/page.tsx' 'components/sales/product-catalog-workspace.tsx' 'app/(erp)/sales/page.tsx' 'components/layout/erp-shell.tsx' 'tests/sales-product-catalog.test.cjs' --max-warnings 0
node --experimental-strip-types --test tests/sales-product-catalog.test.cjs tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/customer-opportunity.test.cjs tests/erp-shell-navigation.test.cjs
```

## تست عملی رابط

پس از موفقیت دستورات:

1. با کاربری که هر سه مجوز سراسری بالا را دارد وارد شوید.
2. از منوی فروش، «کاتالوگ محصولات نهایی» را باز کنید.
3. یک محصول دارای BOM و مسیر مصوب را بازبینی کنید.
4. یک محصول فاقد BOM یا مسیر را بررسی کنید؛ باید هشدار وضعیت فنی نشان داده شود.
5. جست‌وجوی کد و نام محصول و صفحه‌بندی را بررسی کنید.
6. مطمئن شوید هیچ دکمه‌ای برای تغییر کالا، BOM، موجودی یا تولید در این صفحه وجود ندارد.

## خارج از محدوده این مرحله

نمایش موجودی قابل فروش و رزروشده، وضعیت زنده سفارش‌های تولید، درخواست تعریف محصول جدید، پیش‌فاکتور، ارزش افزوده، پرداخت، چک، فاکتور نهایی، تولید مازاد و QR عمومی کالا در بسته‌های بعدی انجام می‌شوند.
