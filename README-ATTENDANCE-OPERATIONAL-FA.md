# سهند ERP — ثبت تردد با تطبیق چهره و GPS (مرحله عملیاتی)

این بسته بر اساس آخرین نسخه بازسازی‌شده تا Assignment-Location-Edit است. فایل‌ها کامل و آماده جایگزینی‌اند. از فایل‌های هم‌نام نسخه پشتیبان بگیرید؛ این بسته تغییرات محلی خارج از نسخه‌های تحویلی را ندیده است. هیچ migration یا کتابخانه جدیدی لازم نیست.

## فعال‌سازی

هر دو سرور را متوقف کنید، ZIP را در ریشه پروژه استخراج کنید و در فایل `.env` مقدار زیر را (فقط یک بار) قرار دهید:

```dotenv
ATTENDANCE_FACE_MATCH_ONLY_ENABLED=true
```

این تنظیم آگاهانه تشخیص ضدجعل را از سیاست ثبت واقعی حذف می‌کند. دیگر مدل anti-spoof-mn3 برای تردد لازم نیست. YuNet و SFace موجود، کلید رمزنگاری مرجع، کلید سرویس داخلی، مجوز ثبت تردد، انتصاب فعال و محل دارای محدوده معتبر همچنان لازم هستند. تنظیمات قدیمی Enrollment را تغییر ندهید. برای حذف ابزار آزمایشی از محیط عملیاتی می‌توان `LOCAL_FACE_DIAGNOSTICS=false` و `ATTENDANCE_FACE_SELF_TEST_ENABLED=false` گذاشت. APIهای آزمایشی به‌صورت مستقل و بدون امکان ثبت تردد باقی مانده‌اند.

### امنیت و محدودیت

- هر سه تصویر باید دقیقاً یک چهره با کیفیت مناسب داشته باشند و با مرجع همان حساب تطبیق کنند. حداقل شباهت کسینوسی خام 0.65 است (آستانه اولیه، کالیبره نشده؛ درصد اطمینان نیست). مدل‌ها همان فایل‌های قبلی با بررسی SHA256 هستند.
- داده GPS تازه، دقت و فاصله مجموعاً در شعاع تعریف‌شده (حداکثر 25 متر) لازم است. این مکانیزم جعل GPS را تضمینی تشخیص نمی‌دهد.
- چالش 90 ثانیه‌ای سرور، کنترل مجوز و مالکیت، نشست تک‌مصرف، قفل دوره، وضعیت ورود/خروج، شیفت و محاسبات قبلی حفظ شده‌اند. تغییر مرجع یا محل خدمت در حین احراز باعث رد درخواست می‌شود. نشست Python موقت و محدود است.
- نتیجه فقط GPS و FACE را به عنوان PASSED ثبت می‌کند. LIVENESS ثبت یا تأیید نمی‌شود. در نتیجه ممکن است عکس/فیلم یا دوربین مجازی بتواند تطبیق را پشت سر بگذارد. برای پرسنل فاقد رضایت یا مشکل سخت‌افزاری روش ثبت جایگزین توسط منابع انسانی لازم است.
- وابستگی تخصیص زنده تولید به حضور معتبر: وقتی همین پرچم فعال است، علاوه بر رکوردهای قدیمی GPS/FACE/LIVENESS معتبر، رکوردهای GPS/FACE موتور SFace با متادیتای صریح FACE_MATCH_ONLY معتبر شناخته می‌شوند. رکورد ناقص قدیمی یا دارای LIVENESS ناموفق پذیرفته نمی‌شود. سایر قواعد تخصیص و ظرفیت عوض نشده‌اند. برای برگشت به سیاست قبلی پرچم را false کنید و هر دو سرور را مجدداً راه‌اندازی کنید؛ هیچ رکوردی پاک نمی‌شود.

## تست

در ریشه پروژه:

```powershell
npx tsc --noEmit
npx eslint . --quiet
node --experimental-strip-types --test tests/face-match-operation.test.cjs tests/daily-shift-resolver.test.cjs tests/pwa-mobile-bootstrap.test.cjs tests/pwa-hardware-preview.test.cjs tests/face-lab-boundaries.test.cjs tests/pad-lab-boundaries.test.cjs tests/face-enrollment-boundaries.test.cjs tests/enrolled-diagnostics.test.cjs tests/attendance-workspace.test.cjs tests/location-map-picker.test.cjs tests/assignment-details-edit.test.cjs tests/production-managed-assignment.test.cjs tests/production-managed-assignment-service.test.cjs tests/leave-early-return-service.test.cjs tests/exceptional-shift-api.test.cjs tests/erp-shell-navigation.test.cjs
npx tsx --test tests/attendance-punch-policy.test.ts tests/attendance-calculator.test.ts tests/attendance-engine-audit.test.ts tests/monthly-period-lock-policy.test.ts
Push-Location .\services\face-local
.\.venv\Scripts\python.exe -m unittest -v test_face_lab test_pad_lab test_enrollment_quality test_enrolled_trial test_face_match
Pop-Location
npm run build
```

در محیط توسعه بسته: 141 تست Node CJS، 36 تست موتور کارکرد TypeScript (با ts-node transpile-only) و 37 تست Python موفق بودند. 14 فایل TS/TSX از نظر نحو بررسی شدند. آزمون‌های Node با دیتابیس و ارائه‌دهنده چهره شبیه‌سازی‌شده‌اند. اجرای واقعی مدل ONNX، PostgreSQL، مرورگر Safari و Build کامل به علت نبود وابستگی‌ها و مدل‌ها در محیط تهیه بسته انجام نشده است. نخستین ثبت عملیاتی را در محیط تست و با حساب مجاز انجام دهید.

## اجرای سرورها

Python در یک پنجره PowerShell:

```powershell
.\services\face-local\.venv\Scripts\python.exe -m uvicorn main:app --app-dir services/face-local --env-file .env --host 127.0.0.1 --port 8765
```

ERP را پس از Build با روش HTTPS فعلی `https-local.cjs` اجرا کنید. برای تست محلی PC از `next start --hostname localhost --port 3000` نیز می‌توان استفاده کرد. روی گوشی HTTPS معتبر لازم است.

## مسیرها

- `/attendance/mobile` (مسیر Shell ثبت ورود و خروج من؛ alias قبلی `/attendance/local-mobile` نیز حفظ شده)
- `/attendance/my` (مشاهده کارکرد)
- `/hr/personnel/biometrics` (مدیریت مرجع؛ ظاهر پنل داخل پرونده هم اصلاح شده)
- `/organization/attendance-locations` (تنظیم محدوده و نقشه موجود)

در صفحه کارمند، در صورت آماده بودن مجوز، انتصاب، محل و مرجع و فعال بودن پرچم، دکمه‌های ورود/خروج قابل استفاده‌اند. پیام موفقیت فقط بعد از پاسخ موفق سرور نمایش داده می‌شود. ثبت واقعی است، نه آزمایش. حساب کارمند آزمایشی در محل مجاز و سپس مشاهده رکورد در کارکرد/پنل HR را بررسی کنید. اگر خارج از محدوده، کیفیت نامناسب، چهره متفاوت یا دوره بسته باشد، ثبت نباید انجام شود. تصاویر خام عملیات در دیتابیس ذخیره نمی‌شوند.
