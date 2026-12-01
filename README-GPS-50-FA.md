# اصلاح محدودیت GPS و محدوده حضور

دو شرط مستقل: خطای تخمینی GPS مثبت و حداکثر 50 متر؛ فاصله از نقطه مرجع حداکثر شعاع تنظیم‌شده محل (سقف 50 متر). جمع فاصله و خطا حذف شده است. تازگی GPS (10 ثانیه)، اعتبار مختصات، مجوز، چالش، تطبیق چهره و موتور کارکرد حفظ شده‌اند. GPS نمی‌تواند جعل موقعیت یا حضور فیزیکی واقعی را تضمین کند.

فایل‌های کامل ZIP را در ریشه پروژه جایگزین کنید. Migration یا تغییر env یا Python لازم نیست. نقشه اصلاح‌شده TypeScript قبلی دست نخورده است.

پس از Build و اجرای HTTPS، از ساختار سازمانی > محدوده مکانی حضور و غیاب، محل کارخانه را انتخاب کنید و بدون تغییر مختصات، شعاع 50 را ذخیره کنید. تنظیمات قبلی 25 متر خودکار تغییر نمی‌کنند؛ محل جدید پیش‌فرض 50 متر دارد. شعاع‌های کوچک‌تر همچنان معتبرند. برای نقطه مرجع، انتخاب دقیق روی نقشه بهتر از GPS با خطای زیاد است.

```powershell
npx tsc --noEmit
npx eslint . --quiet
node --test tests/gps-50-policy.test.cjs tests/attendance-workspace.test.cjs tests/face-lab-boundaries.test.cjs tests/location-map-picker.test.cjs tests/face-match-operation.test.cjs tests/pwa-mobile-bootstrap.test.cjs tests/pwa-hardware-preview.test.cjs tests/assignment-details-edit.test.cjs tests/organization-manager-chain.test.cjs tests/leave-early-return-service.test.cjs tests/exceptional-shift-api.test.cjs
node --import tsx --test tests/worktime-allocation-gps.test.ts tests/monthly-period-lock-policy.test.ts tests/attendance-engine-audit.test.ts
npm run build
```

تست‌های Node: 69 موفق. تست‌های TypeScript موتور کارکرد: 20 موفق (ts-node در محیط توسعه بسته). Build کامل و اجرای گوشی باید در محیط پروژه تایید شوند.
