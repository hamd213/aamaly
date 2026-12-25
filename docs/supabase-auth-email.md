# ضبط إيميلات أعمالي في Supabase

رابط الاستعادة المطلوب من البرنامج يفتح «أعمالي» نفسه عبر
`aamaly://auth-callback` ويغيّر الباسورد جوا البرنامج.
الرابط المطلوب من الويب يروح لصفحة الويب الاحتياطية
`https://aamaly.vercel.app/?auth=recovery`.
Supabase يتجاهل أي redirect غير مسموح به ويرجع إلى Site URL، ولهذا ظهر `localhost:3000`.

## 1) URL Configuration
Supabase Dashboard → Authentication → URL Configuration:
- Site URL: `https://aamaly.vercel.app`
- Redirect URLs (أضف الأسطر الثلاثة):
  - `aamaly://auth-callback`
  - `https://aamaly.vercel.app/?auth=recovery`
  - `https://aamaly.vercel.app/**`

من غير سطر `aamaly://auth-callback` هيرجع الرابط لصفحة الويب ومش هيفتح البرنامج.

## 2) قالب استعادة كلمة المرور
Authentication → Email Templates → Reset Password:
- Subject: `أعمالي | استعادة كلمة المرور`
- Body: الصق محتوى `supabase/templates/recovery.html` كاملًا (فيه `{{ .ConfirmationURL }}`).
- ملحوظة: تعديل القالب مقفول على الخطة المجانية من غير SMTP خاص.

## 3) اسم المرسل «أعمالي» بدل Supabase Auth
القالب يغيّر شكل الرسالة فقط؛ اسم المرسل يظل Supabase Auth حتى يُضبط SMTP خاص:
Authentication → SMTP Settings → Enable Custom SMTP، من مزوّد مثل Resend على دومين تملكه،
مع Sender name: `أعمالي` وبريد مثل `no-reply@<domain>` بعد توثيق SPF/DKIM في DNS.
بدون دومين خاص لا يمكن إرسالها باسم أعمالي من عنوان موثّق.

## 4) التجربة
محتاج IPA جديد الأول (مخطط `aamaly://` وإضافة `@capacitor/app` أصلية، الـOTA لوحده ما يكفيش).
بعد تثبيته اطلب رابطًا جديدًا من البرنامج (القديم منتهي `otp_expired`) وافتحه مرة واحدة فقط؛
هيفتح «أعمالي» على شاشة اختيار كلمة مرور جديدة. بعض برامج البريد تفتح الروابط للفحص فتستهلكها،
وعندها اطلب رابطًا آخر.
