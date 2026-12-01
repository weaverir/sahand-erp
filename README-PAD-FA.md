# Sahand ERP – مرحله 2B آزمایش ضدجعل چهره

پیش‌نیاز: نصب موفق بسته 2A. این بسته 7 فایل دارد و جایگزین کامل فایل‌های موجود است؛ تنظیمات Next.js، دیتابیس، مجوزها و کارکرد دست نخورده‌اند. مسیر ثبت واقعی هنوز fail-closed است.

1. هر دو سرور را متوقف کنید. فایل‌های ZIP را در ریشه پروژه استخراج و جایگزین کنید. مدل‌های قبلی و .env را نگه دارید.
2. در PowerShell از ریشه پروژه:

```powershell
.\services\face-local\.venv\Scripts\python.exe -m pip install -r .\services\face-local\requirements-pad.txt
```

3. مدل ONNX اصلی (نه IR تبدیل‌شده) را از لینک رسمی زیر دریافت کنید و با نام `anti-spoof-mn3.onnx` در `services/face-local/models/` کنار دو مدل قبلی قرار دهید:
https://storage.openvinotoolkit.org/repositories/open_model_zoo/public/2022.1/anti-spoof-mn3/anti-spoof-mn3.onnx

مشخصات رسمی: https://github.com/openvinotoolkit/open_model_zoo/blob/master/models/public/anti-spoof-mn3/README.md
هش رسمی: https://raw.githubusercontent.com/openvinotoolkit/open_model_zoo/master/models/public/anti-spoof-mn3/model.yml
مدل اصلی با MIT معرفی شده؛ حقوق وزن‌ها، داده آموزشی، شرایط پردازش بیومتریک و سیاست حفظ حریم خصوصی برای استفاده عملیاتی باید بررسی شوند. در این بسته وزن مدل توزیع نشده است.

```powershell
Get-FileHash .\services\face-local\models\anti-spoof-mn3.onnx -Algorithm SHA384
```

SHA384: `6de4534964b723397b3e8c995cadcf43bc007cc2f9930b95ae25f76adccece5d1d4d058d0b15117b9e4a9f758424f92a` (12270179 bytes). فایل خراب یا متفاوت رد می‌شود. اگر مسیر سفارشی LOCAL_FACE_LAB_MODEL_DIR دارید مدل را همان‌جا بگذارید. متغیر LOCAL_FACE_DIAGNOSTICS=true و کلید مشترک مرحله قبلی کافی است.

4. تست‌ها:

```powershell
npx tsc --noEmit
npx eslint . --quiet
node --test tests/pwa-mobile-bootstrap.test.cjs tests/pwa-hardware-preview.test.cjs tests/face-lab-boundaries.test.cjs tests/pad-lab-boundaries.test.cjs
Push-Location .\services\face-local
.\.venv\Scripts\python.exe -m unittest -v test_face_lab test_pad_lab
Pop-Location
npm run build
```

5. سرور Python در پنجره اول:

```powershell
.\services\face-local\.venv\Scripts\python.exe -m uvicorn main:app --app-dir services/face-local --env-file .env --host 127.0.0.1 --port 8765
```

سرور ERP در پنجره دوم:

```powershell
.\node_modules\.bin\next.cmd start --hostname localhost --port 3000
```

6. با حساب دارای مجوز سراسری hr.personnel.update به http://localhost:3000/attendance/mobile بروید. رضایت آزمایش جدید را انتخاب کرده و «شروع آزمایش ضدجعل» را بزنید. دستور بالای دوربین را دنبال کنید. تصویر وب‌کم در این صفحه آینه‌ای نیست؛ جهت را نسبت به تصویر روی صفحه رعایت کنید. چالش شامل چهار مرحله است. پس از پایان دوربین بسته می‌شود. در صورت رها کردن آزمایش ممکن است برای شروع مجدد لازم باشد 60 ثانیه از شروع قبلی گذشته باشد.

7. آزمون‌های دستی: چهره واقعی (چند بار در نور کافی)، عکس خودتان روی صفحه گوشی دیگر، عکس چاپ‌شده خودتان، فیلم ضبط‌شده خودتان، عدم اجرای دستور حرکت. نتیجه و امتیازها را گزارش کنید؛ هیچ تصویر یا داده شخصی دیگری لازم نیست. آزمایش فرد دیگر فقط با رضایت او؛ این مسیر مرجع ثبت‌شده هویت ندارد و تنها پیوستگی چهره در یک چالش را بررسی می‌کند.

محدودیت: PAD تک‌فریم + چهار تصویر پراکنده + چالش حرکت با برآورد نقاط YuNet یک آزمایش مقدماتی است، نه تضمین Liveness. امتیاز PAD احتمال کالیبره‌شده یا درصد اطمینان نیست. آستانه‌ها آزمایشی‌اند. تشخیص جریان دوربین جعلی یا بازپخش پیشرفته تضمین نمی‌شود. داده تصویری و بردار در دیتابیس یا دیسک نوشته نمی‌شوند؛ در سرویس، بردار موقت و اطلاعات چالش در RAM نگهداری و پس از پایان/انقضا حذف می‌شوند؛ پاک‌سازی فیزیکی حافظه تضمین نمی‌شود. مسیر آزمایش هرگز اجازه ثبت تردد نمی‌دهد. Python با یک worker محلی اجرا شود. مدل واقعی PAD و یکپارچه‌سازی Build/ESLint روی PC هنوز باید آزمایش شوند. تست‌های محیط ساخت: 12 Node ساختاری و 18 Python (بخشی با مدل شبیه‌سازی‌شده) موفق.
