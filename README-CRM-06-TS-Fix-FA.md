# اصلاح TypeScript و ESLint مرحله CRM-06

## فایل‌های جایگزین

دو فایل کامل زیر را با حفظ مسیر در پروژه جایگزین کنید:

- `modules/sales/customer-opportunity-policy.ts`
- `modules/sales/customer-opportunity-service.ts`

## اصلاحات

1. نوع خروجی `parseOpportunityQuery` اکنون صریحاً `"ALL" | OpportunityStage` است؛ مقدار مرحله پس از اعتبارسنجی به نوع محدودشده تبدیل می‌شود تا فیلتر Prisma با enum سازگار باشد.
2. ساختار `fields` در `saveOpportunity` فقط فیلدهای مجاز مدل فرصت را برمی‌دارد. `version` همچنان در کنترل هم‌زمانی استفاده می‌شود و دیگر به‌اشتباه در destructuring بلااستفاده نمی‌ماند.

## نکات ایمنی

- این بسته هیچ Migration یا تغییر Prisma Schema ندارد.
- `migrate deploy`، `db push`، `db reset` و `prisma generate` لازم نیست.
- پیش از جایگزینی، از دو فایل فعلی نسخه پشتیبان بگیرید.
- پس از جایگزینی، دستورات بررسی را یکجا اجرا کنید.
