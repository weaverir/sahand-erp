# Sahand ERP — اصلاح TS5097 و هشدار ESLint مرحله ۱۰

## مبنای اصلاح
این فایل‌ها بر اساس `tsconfig.json` از سورس اصلی ارسالی و `components/layout/erp-shell.tsx` از بسته مرحله ۱۰ آماده شده‌اند. اگر این دو فایل را بعداً در سیستم خودت تغییر داده‌ای، **قبل از جایگزینی کامل، تفاوت‌ها را بررسی کن**.

## تنها دو تغییر
1. `tsconfig.json`: گزینه `"allowImportingTsExtensions": true` دقیقاً پس از `"noEmit": true` افزوده شد. این گزینه خطای TS5097 برای import فایل `goods-receipt-policy.ts` از `stock-availability-policy.ts` را برطرف می‌کند. این تنظیم به علت `"noEmit": true` قابل استفاده است؛ `target`, `module`, `moduleResolution` و دیگر تنظیمات دست‌نخورده‌اند.
2. `components/layout/erp-shell.tsx`: تنها خط تعریف متغیر استفاده‌نشده `shellDark` حذف شد. هیچ JSX، منو، مجوز، رفتار دارک‌مود یا مسیر دیگری تغییر نکرد.

## نصب در ریشه پروژه (PowerShell)
از فایل‌های فعلی نسخه پشتیبان تهیه کن:

```powershell
Copy-Item '.\tsconfig.json' '.\tsconfig.json.bak-phase10'
Copy-Item '.\components\layout\erp-shell.tsx' '.\components\layout\erp-shell.tsx.bak-phase10'
```

ZIP را در مسیر ریشه `sahand` استخراج کن تا فقط این دو فایل جایگزین شوند.

## تست

```powershell
npx tsc --noEmit
npx eslint 'components/layout/erp-shell.tsx' 'modules/warehouse/goods-receipt-policy.ts'
node --experimental-strip-types --test tests/goods-receipt-policy.test.cjs tests/material-kit-plan.test.cjs tests/warehouse-phase10-security.test.cjs
npm run build
```

اگر `npm run build` همچنان خطای `Route segment config "runtime" is not compatible with nextConfig.cacheComponents` از فایل `app/api/production/mrp/preview/route.ts` داشت، **آن خطا مستقل از این دو اصلاح است** و باید جداگانه و پس از بررسی فایل مسیر حل شود. این بسته هیچ فایل دیگری را تغییر نمی‌دهد. هشدارهای Turbopack درباره dynamic filesystem access نیز با این تغییر ارتباطی ندارند.

## تأیید انجام‌شده
- ۱۰۲ تست واحد/ساختاری در نسخه آزمایشی منبع مرحله ۱۰ موفق: ۱۰۲ از ۱۰۲.
- بررسی متمرکز TypeScript روی `goods-receipt-policy.ts` و `stock-availability-policy.ts` با پارامترهای اصلی پروژه و `--allowImportingTsExtensions` موفق.
- بررسی تفاوت دو فایل: دقیقاً یک گزینه در JSON افزوده و یک خط بلااستفاده از shell حذف شده است.
- امکان اجرای TypeScript کامل، ESLint و Next build با وابستگی‌های واقعی کاربر در این محیط وجود ندارد؛ حتماً روی سیستم پروژه اجرا شوند.

## بازگشت

```powershell
Copy-Item '.\tsconfig.json.bak-phase10' '.\tsconfig.json' -Force
Copy-Item '.\components\layout\erp-shell.tsx.bak-phase10' '.\components\layout\erp-shell.tsx' -Force
```

این بسته **تغییر مدل Prisma، Migration، API، داده موجودی یا دیتابیس ندارد**.
