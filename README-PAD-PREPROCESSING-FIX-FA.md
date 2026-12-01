# Sahand ERP — اصلاح پیش‌پردازش PAD مرحله 2B

این بسته فقط فایل‌های کامل جایگزین‌شونده را دارد و مدل، دیتابیس، تنظیمات Next.js، مجوزها و مسیر ثبت تردد را تغییر نمی‌دهد.

## علت خطا

فایل `anti-spoof-mn3.onnx` که از Open Model Zoo دریافت شده، نسخه تبدیل‌شده است. طبق `model.yml` رسمی، تبدیل ONNX با `mean_values`، `scale_values` و `reverse_input_channels` انجام شده و ورودی نسخه تبدیل‌شده BGR است. کد قبلی دوباره BGR را به RGB تبدیل و نرمال‌سازی می‌کرد؛ بنابراین ورودی مدل دوبار تبدیل می‌شد.

همچنین crop قبلی فقط bounding box فشرده YuNet بود. نمونه مرجع anti-spoof-mn3 محدوده چهره را ۱۰٪ از چپ و راست و ۴۰٪ از بالا گسترش می‌دهد تا زمینه صورت حذف نشود. این بسته همین قرارداد را برای crop اعمال می‌کند.

منابع مشخصات مدل:
- https://github.com/openvinotoolkit/open_model_zoo/blob/master/models/public/anti-spoof-mn3/README.md
- https://raw.githubusercontent.com/openvinotoolkit/open_model_zoo/master/models/public/anti-spoof-mn3/model.yml
- https://github.com/Kazuhito00/FaceDetection-Anti-Spoof-Demo/blob/main/demo_anti_spoof.py

## فایل‌های داخل بسته

- `services/face-local/pad_lab.py` — پیش‌پردازش و crop اصلاح‌شده، نمایش هر دو امتیاز real/spoof
- `services/face-local/test_pad_lab.py` — تست قرارداد BGR، crop و خروجی مدل
- `components/attendance/local-mobile-attendance.tsx` — نمایش امتیاز PAD spoof کنار real
- `tests/pad-lab-boundaries.test.cjs` — تست مرزی جلوگیری از بازگشت باگ

## نصب

1. سرویس Python و Next.js را با Ctrl+C متوقف کن.
2. ZIP را در ریشه پروژه استخراج و فقط فایل‌های هم‌مسیر را جایگزین کن.
3. مدل `anti-spoof-mn3.onnx` و `.env` فعلی را نگه دار؛ دانلود مجدد مدل یا نصب پکیج لازم نیست.
4. تست‌ها را اجرا کن:

```powershell
npx tsc --noEmit
npx eslint . --quiet
node --test tests/pwa-mobile-bootstrap.test.cjs tests/pwa-hardware-preview.test.cjs tests/face-lab-boundaries.test.cjs tests/pad-lab-boundaries.test.cjs
Push-Location .\services\face-local
.\.venv\Scripts\python.exe -m unittest -v test_face_lab test_pad_lab
Pop-Location
npm run build
```

5. اگر Build موفق بود، Python و ERP را مانند قبل اجرا کن.

## تست عملی

در `http://localhost:3000/attendance/mobile` آزمایش 2B را با رضایت دوباره اجرا کن. اکنون برای هر فریم هر دو مقدار `PAD real` و `PAD spoof` نمایش داده می‌شوند. انتظار می‌رود ورودی زنده از مقدار قبلی بسیار بهتر شود، اما قبولی تضمین‌شده نیست؛ مدل روی CelebA-Spoof آموزش دیده و ممکن است نسبت به وب‌کم، نور، فاصله یا crop خاص حساس باشد. آستانه 0.80 عمداً فعلاً تغییر نکرده است تا صرفاً برای عبور دادن چهره زنده، کنترل امنیتی ضعیف نشود.

**مهم:** این آزمایش تشخیصی است. `livenessPassed` و `attendanceAuthorized` همیشه false باقی می‌مانند و هیچ ثبت ورود/خروجی انجام نمی‌شود. نتیجه یک یا چند وب‌کم برای فعال‌سازی عملیاتی کافی نیست؛ باید با مجموعه‌ای از نمونه‌های زنده و حملات عکس/نمایشگر/ویدئو ارزیابی شود.
