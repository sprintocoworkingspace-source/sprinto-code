# دليل تأمين وتشغيل نظام SprintO

## 1. إعداد Google Apps Script
1. افتح ملف الـ Google Sheet الخاص بك (وتأكد أن صلاحية المشاركة **Restricted / خاص بك فقط**).
2. من القائمة العلوية اختر **Extensions > Apps Script**.
3. استبدل الكود الموجود بالكود الجديد في ملف `google-apps-script.js`.
4. من القائمة الجانبية ادخل إلى **Project Settings** (أيقونة الترس) -> انزل إلى **Script Properties** -> اضغط **Add script property**:
   - **Property:** `API_SECRET_TOKEN`
   - **Value:** كلمة سر قوية وعشوائية (مثلاً 32-64 حرفاً).
5. اضغط **Deploy > Manage deployments** (أو New deployment) بصلاحية:
   - Execute as: **Me**
   - Who has access: **Anyone**
6. انسخ رابط الـ Web App الجديد.

## 2. إعداد Vercel (لإخفاء الروابط تماماً عن المتصفح)
1. ارفع المشروع على Vercel (أو GitHub مربوط بـ Vercel).
2. من لوحة تحكم Vercel: **Settings > Environment Variables** أضف المتغيرات التالية:
   - `GOOGLE_SCRIPT_URL`: رابط الـ Web App الذي نسخته من الخطوة السابقة.
   - `API_SECRET_TOKEN`: نفس الكلمة السرية التي وضعتها في Script Properties.
   - `ALLOWED_ORIGIN`: رابط موقعك على Vercel (مثال: `https://sprinto-app.vercel.app`).
3. أعد عمل **Redeploy** للمشروع.

بهذه الطريقة، المتصفح يرسل البيانات فقط إلى `/api/register` على نفس الدومين، ولا يمكن لأي شخص عبر DevTools أو View Source الوصول إلى رابط Google Apps Script أو Google Sheet أو المفتاح السري.
