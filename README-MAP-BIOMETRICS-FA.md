# اصلاحیه نقشه و بیومتریک — پس از مرحله ۵

سرور ERP را متوقف کنید، نسخه پشتیبان از فایل‌های هم‌نام تهیه کنید و فایل‌های این ZIP را در ریشه پروژه جایگزین کنید. این بسته بر اساس مرحله ۵ و بسته‌های قبلی است. Shell، تنظیمات Next.js، Prisma، Python و محاسبات حضور و غیاب تغییر نمی‌کنند. هیچ migration یا کتابخانه جدیدی لازم نیست.

## نقشه
در سازمان ← محدوده مکانی حضور و غیاب، محل موجود را انتخاب کنید یا محل جدید بسازید. نمایش نقشه را بزنید، با کشیدن نقشه و دکمه‌های جهت و + و − حرکت کنید. برای انتخاب نقطه زوم ۱۵ یا بیشتر (ترجیحاً ۱۸/۱۹) لازم است. روی نقطه بزنید؛ مختصات و نشانگر و شعاع به‌روز می‌شوند. انتخاب خودکار ذخیره نمی‌شود. پس از بررسی نقطه و شعاع ۱ تا ۲۵ متر، ذخیره محدوده را بزنید. اگر مختصات موجود است دکمه مرکز روی مختصات نقشه را روی آن می‌برد. تخصیص محل به واحد/انتصاب مانند قبل است.
نقشه آزمایشی به tile.openstreetmap.org متصل می‌شود، attribution دارد، فقط با درخواست مدیر بارگذاری می‌شود و کش مرورگر را دور نمی‌زند. ارائه‌دهنده نقشه IP و محدوده نمایش و origin درخواست را دریافت می‌کند؛ تصویر و داده پرسنلی به آن ارسال نمی‌شود. در صورت نبود اینترنت مختصات دستی/GPS قبلی در دسترس است. استفاده سازمانی گسترده نیازمند ارائه‌دهنده مناسب یا میزبانی داخلی است. NEXT_PUBLIC_ATTENDANCE_MAP_TILES در صورت نیاز قابل تنظیم به سرویس raster سازگار با الگوی {z}/{x}/{y} و داده OSM است (با رعایت شرایط و attribution ارائه‌دهنده). https://operations.osmfoundation.org/policies/tiles/

## ثبت بیومتریک
در منابع انسانی ← مدیریت بیومتریک پرسنل، ثبت/مدیریت بیومتریک را برای یک کارمند بزنید. پنل در همان صفحه باز می‌شود و وضعیت را خودکار می‌خواند. با مجوز hr.personnel.view ALL و hr.personnel.update ALL، یک مدیر غیر از شخص موردنظر، برای کارمند فعال یا در مرخصی، رضایت مستند و بررسی هویت حضوری را تأیید کند. دوربین جلو/پشت را انتخاب، عکس بگیرد و ثبت رمزنگاری‌شده را بزند. پیام پیش‌نیاز ناقص صریح‌تر شده است. خطاهای واقعی DB یا سرویس بدون نمایش اسرار به‌صورت پیام امن گزارش می‌شوند. اگر ثبت انجام نشد متن خطای UI و status درخواست /api/attendance/face-profile را ارسال کنید، نه تصویر یا کلید.
در .env بررسی کنید ATTENDANCE_FACE_ENROLLMENT_ENABLED=true، ATTENDANCE_BIOMETRIC_KEY_V1 با 32 بایت base64 و LOCAL_FACE_SERVICE_KEY با حداقل 32 کاراکتر موجود باشد. کلید موجود را عوض نکنید. سرویس Python مرحله ۳ و ERP باید با همان .env اجرا شوند. HTTPS مورد اعتماد یا localhost الزامی است. قفل ثبت واقعی تردد و کنترل‌های دسترسی و کیفیت همچنان برقرارند.

## تست
npx tsc --noEmit
npx eslint . --quiet
node --test tests/location-map-picker.test.cjs tests/attendance-workspace.test.cjs tests/face-enrollment-boundaries.test.cjs tests/enrolled-diagnostics.test.cjs tests/pwa-mobile-bootstrap.test.cjs tests/pwa-hardware-preview.test.cjs tests/face-lab-boundaries.test.cjs tests/pad-lab-boundaries.test.cjs tests/erp-shell-navigation.test.cjs tests/material-kit-navigation-security.test.cjs tests/production-shell-navigation.test.cjs tests/warehouse-navigation-security.test.cjs tests/warehouse-phase9-fix-navigation.test.cjs
npm run build

71 تست ساختاری و شبیه‌سازی‌شده و بررسی نحوی 6 فایل TS/TSX در محیط توسعه بسته موفق بود. مرورگر واقعی، بارگذاری نقشه، کیفیت دوربین، PostgreSQL واقعی، Build/TypeScript کامل و ESLint روی سیستم شما هنوز تأیید نشده است. علت دقیق گزارش ناموفق بیومتریک بدون پیام خطای واقعی مشخص نیست؛ اصلاحیه اصطکاک رابط را حذف و موانع قابل تشخیص را صریح می‌کند.
