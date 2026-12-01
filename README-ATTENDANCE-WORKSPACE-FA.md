# مرحله ۵ — محیط مدیریت بیومتریک و محدوده حضور

مبنای بسته: سورس در دسترس مرحله ۴ و اصلاحات قبلی. فایل‌ها کامل هستند؛ قبل از جایگزینی از فایل‌های هم‌نام نسخه پشتیبان بگیرید (خصوصاً Shell اگر بعد از مرحله ۴ تغییر محلی داشته است). نصب پکیج، مدل، migration یا تغییر env جدید لازم نیست. تنظیمات HTTPS فعلی حفظ می‌شوند.

## مسیرها
- منوی اصلی ← ثبت ورود و خروج: `/attendance/mobile` (مجوز `attendance.attendance.create`). مسیر قدیمی `/attendance/local-mobile` نیز حفظ شده. اطلاعات آمادگی، مرجع، انتصاب و نام محل و شعاع نمایش داده می‌شوند. دکمه‌های عملیاتی فعلاً قفل‌اند؛ آزمون مرحله ۴ تردد ایجاد نمی‌کند. مدیر دارای مجوز سراسری ویرایش پرسنل در صورت روشن بودن diagnostics همچنان می‌تواند از آدرس مستقیم آزمایش را انجام دهد.
- منابع انسانی ← مدیریت بیومتریک پرسنل: `/hr/personnel/biometrics` (هر دو مجوز `hr.personnel.view` و `hr.personnel.update` با ALL). جست‌وجو، فهرست وضعیت و لینک بخش موجود پرونده. در پرونده روی دریافت/بروزرسانی وضعیت بزنید؛ سپس با رضایت مستند، تایید هویت حضوری، دوربین و ثبت رمزنگاری‌شده اقدام کنید. برای خود مدیر باید مدیر مجاز دیگری اقدام کند. حذف تصویر مرجع بدون حذف پرونده موجود است. نیازمند `ATTENDANCE_FACE_ENROLLMENT_ENABLED=true`، کلید بیومتریک قبلی و Python فعال. 
- سازمان ← محدوده مکانی حضور و غیاب: `/organization/attendance-locations` با `organization.locations.manage` و ALL. محل فعال موجود را انتخاب یا محل جدید با کد و نام ایجاد کنید. از GPS گوشی در محل کار با دقت ۱۰ متر یا بهتر استفاده کنید یا مختصات بررسی‌شده را دستی وارد کنید. سپس شعاع ۱ تا ۲۵ و ذخیره. تنظیم موجود با revision و تراکنش Serializable کنترل می‌شود؛ audit ثبت می‌شود. هیچ تغییر خودکار در انتصاب انجام نمی‌شود. در چارت، محل واحد یا در انتصاب محل خدمت را تعیین کنید؛ محل مستقیم انتصاب بر محل واحد اولویت دارد. در صورت نبود امکان ویرایش محل در انتصاب موجود، محل واحد را تنظیم کنید؛ از ایجاد انتصاب دوم خودداری کنید. شعاع بیش از ۲۵ مجاز نیست و دقت + فاصله باید در شعاع باشد. GPS مرورگر به تنهایی ضدجعل قطعی نیست.

## آزمون
در ریشه پروژه، پس از توقف سرور ERP و جایگزینی فایل‌ها:
```powershell
npx tsc --noEmit
npx eslint . --quiet
node --test tests/attendance-workspace.test.cjs tests/pwa-mobile-bootstrap.test.cjs tests/pwa-hardware-preview.test.cjs tests/face-lab-boundaries.test.cjs tests/pad-lab-boundaries.test.cjs tests/face-enrollment-boundaries.test.cjs tests/enrolled-diagnostics.test.cjs tests/erp-shell-navigation.test.cjs tests/material-kit-navigation-security.test.cjs tests/production-shell-navigation.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-phase9-fix-navigation.test.cjs
npm run build
```
سپس سرویس Python و ERP HTTPS را مانند قبل اجرا کنید. در محیط تهیه بسته ۶۶ تست Node (ساختاری و شبیه‌سازی API) موفق بود؛ ۱۰ فایل TS/TSX از نظر نحو بررسی شدند. وابستگی‌های کامل و PostgreSQL در محیط تهیه بسته موجود نبودند؛ TypeScript کامل، ESLint، Build و تست عملی ویندوز انجام نشده‌اند. سرویس Python تغییر نکرده است.

## محدودیت
ثبت واقعی تردد عمداً فعال نشده: تست عملی PAD پس از اصلاح، آزمون حملات و اتصال به تایید عملیاتی لازم است. مکانیزم ثبت واقعی قبلی، شیفت، مرخصی، کارکرد، جبران کسری و قفل دوره تغییر نکرده‌اند. سیاست رضایت و مسیر جایگزین غیربیومتریک برای بهره‌برداری لازم‌اند. گواهی HTTPS آزمایشی فقط برای دستگاه‌های مورد اعتماد است.
