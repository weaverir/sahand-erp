# آزمایش محلی موتور چهره سهند — مرحله ۲A

این بسته برای PC و آزمایش با چهره خود فرد و رضایت او است؛ نه ثبت تردد واقعی. مدل‌ها در ZIP نیستند. هیچ migration یا تغییر Prisma، GPS، جبران کسری، مرخصی یا محاسبات کارکرد ندارد. سرویس قدیمی main.py با افزودن یک endpoint مستقل حفظ شده و Liveness واقعی همچنان fail-closed است. آزمایش جدید فقط با فعال‌سازی صریح در محیط و حساب دارای hr.personnel.update با Scope ALL و روی localhost مجاز است. سرور را در این مرحله فقط به loopback متصل کنید. تشخیص شباهت آزمایشی به معنی احراز هویت یا زنده بودن نیست. برای کاربرد عملیاتی، مجوز مدل/داده آموزشی، PAD، کالیبراسیون و سیاست رضایت/حذف داده باید بررسی شود.

## ۱. فایل‌ها را دستی در ریشه پروژه جایگزین کنید
پیش از جایگزینی، نسخه پشتیبان بگیرید. فایل اصلی سرویس از ZIP قدیمی استخراج شده؛ اگر آن را جداگانه تغییر داده‌اید، ابتدا مقایسه کنید. فایل‌های Next.js با آخرین ZIP و اصلاح PWA ادغام شده‌اند. تنظیمات Next.js و فایل .env جایگزین نمی‌شوند.

## ۲. Python و مدل‌ها
Python 3.11 یا 3.12 64-bit پیشنهاد می‌شود. از ریشه پروژه در PowerShell:

```powershell
py -3.11 -m venv .\services\face-local\.venv
.\services\face-local\.venv\Scripts\python.exe -m pip install -r .\services\face-local\requirements-lab.txt
```

اگر فقط Python 3.12 دارید به جای `-3.11` از `-3.12` استفاده کنید. مدل‌ها را از مخزن OpenCV دستی دریافت کرده و با نام اصلی در `services/face-local/models/` قرار دهید:

- https://huggingface.co/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx
- https://huggingface.co/opencv/face_recognition_sface/resolve/main/face_recognition_sface_2021dec.onnx

SHA256 مورد انتظار:
- YuNet: `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`
- SFace: `0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79`

```powershell
Get-FileHash .\services\face-local\models\*.onnx -Algorithm SHA256
```

کد مدل‌ها را در زمان اجرا دانلود نمی‌کند و در صورت فقدان یا عدم تطابق هش رد می‌کند. مجوزهای پوشه مدل‌ها: https://github.com/opencv/opencv_zoo/blob/main/models/face_detection_yunet/LICENSE و https://github.com/opencv/opencv_zoo/blob/main/models/face_recognition_sface/LICENSE . استفاده تجاری و منشأ داده آموزشی قبل از بهره‌برداری بررسی شود.

## ۳. تنظیم .env
فقط این متغیرها را اضافه یا مقدار موجود را اصلاح کنید؛ موارد تکراری نسازید. برای کلید تصادفی (در صورت نداشتن کلید معتبر قبلی):

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

```dotenv
LOCAL_FACE_SERVICE_URL=http://127.0.0.1:8765
LOCAL_FACE_SERVICE_KEY=کلید_واقعی_تصادفی_64_کاراکتری
LOCAL_FACE_DIAGNOSTICS=true
```

کلید را ارسال نکنید و .env را به GitHub نفرستید. در دو پنجره PowerShell از ریشه پروژه:

**پنجره اول**
```powershell
.\services\face-local\.venv\Scripts\python.exe -m uvicorn main:app --app-dir services/face-local --env-file .env --host 127.0.0.1 --port 8765
```

**پنجره دوم** (پس از توقف Next قبلی)
```powershell
npx tsc --noEmit
npx eslint . --quiet
node --test tests/pwa-mobile-bootstrap.test.cjs tests/pwa-hardware-preview.test.cjs tests/face-lab-boundaries.test.cjs
Push-Location .\services\face-local
.\.venv\Scripts\python.exe -m unittest -v test_face_lab
Pop-Location
npm run build
```

اگر همه موفق بودند:
```powershell
.\node_modules\.bin\next.cmd start --hostname localhost --port 3000
```

http://localhost:3000/attendance/mobile را با حساب دارای مجوز سراسری `hr.personnel.update` باز کنید. رضایت آزمایش را تیک بزنید و دکمه آزمایش تشخیص و تطبیق چهره را بزنید. دو تصویر گرفته می‌شوند؛ اول مستقیم و سپس کمی تغییر زاویه. عدد cosineSimilarity فقط امتیاز آزمایشی در بازه -1 تا 1 است؛ درصد اطمینان نیست. هیچ تصویر مرجع، تردد یا مجوز ثبت نمی‌شود. آزمون مستقل GPS و دوربین همچنان هیچ داده‌ای به سرور نمی‌فرستد. Liveness عمدتاً به عمد رد می‌شود و آزمایش آن به مرحله بعد موکول است. پس از اتمام، LOCAL_FACE_DIAGNOSTICS=false و سرورها را restart کنید. 

## ۴. وضعیت تست
۷ تست Python (از جمله TestClient با موتور شبیه‌سازی‌شده و تست fail-closed واقعی سرویس) و ۹ تست ساختاری Node (۶ قبلی و ۳ جدید) در محیط ساخت بسته پاس شدند. بررسی نحوی پنج فایل TS/TSX موفق بود. وزن مدل‌ها، اجرای استنتاج با تصویر واقعی، tsc کامل، eslint کامل، Build و تست عملی مرورگر در محیط کاربر هنوز تأیید نشده‌اند. بدون مدل و بدون Python سرویس جدید قابل استفاده نیست. آزمون کیفیت با آستانه‌های اولیه است و برای بهره‌برداری کافی نیست.
