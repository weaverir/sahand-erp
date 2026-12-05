# Sahand CRM-05 — TypeScript and ESLint correction

این بسته اصلاحی برای پروژه‌ای است که Migration زیر را قبلاً با موفقیت اعمال کرده است:
`20261203100000_customer_crm_followups`

## محتویات
- `modules/sales/customer-follow-up-service.ts` — اصلاح تایپ Prisma Select و نوع خروجی ردیف‌ها؛ بدون تغییر منطق دسترسی یا تراکنش‌ها.
- `app/(erp)/sales/customers/follow-ups/page.tsx` — حذف import استفاده‌نشده.
- `modules/sales/customer-follow-up-policy.ts` — استفاده از بازه محاسبه‌شده ماه شمسی برای اعتبارسنجی روز انتخابی.
- `tests/customer-follow-up.test.cjs` — حذف متغیر تست استفاده‌نشده.

## نصب
1. از پروژه نسخه پشتیبان بگیرید.
2. محتویات ZIP را با حفظ مسیرها در ریشه پروژه کپی و فایل‌ها را جایگزین کنید.
3. هیچ Migration یا تغییر Schema جدیدی وجود ندارد؛ `migrate deploy` و `prisma generate` برای این بسته لازم نیست.
4. دستورات زیر را در PowerShell و ریشه پروژه اجرا کنید:

```powershell
npx tsc --noEmit
npx eslint 'modules/sales/customer-activity-service.ts' 'modules/sales/customer-follow-up-policy.ts' 'modules/sales/customer-follow-up-service.ts' 'app/(erp)/sales/customers/[id]/activities' 'app/(erp)/sales/customers/follow-ups' 'components/layout/erp-shell.tsx' 'prisma/seed.ts' 'tests/customer-activity.test.cjs' 'tests/customer-follow-up.test.cjs'
node --experimental-strip-types --test tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/customer-bulk-assignment.test.cjs tests/customer-classification.test.cjs tests/customer-activity.test.cjs tests/customer-follow-up.test.cjs tests/erp-shell-navigation.test.cjs
```

## محدوده اصلاح
این اصلاحات صرفاً TypeScript/ESLint و اعتبارسنجی بازه تاریخ را هدف می‌گیرند؛ Schema، Migration، داده‌های دیتابیس، مجوزها و جریان ثبت/تغییر پیگیری را تغییر نمی‌دهند.
