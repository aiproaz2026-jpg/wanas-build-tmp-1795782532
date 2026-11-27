# قوالب رسائل الكود (Supabase → Authentication → Email Templates)

الرسالة اللي بتوصل للمستخدم بيتحكم فيها Supabase مش التطبيق. القالب الافتراضي بيبعت **رابط** مش **كود**، عشان كده لازم تستبدله بالقوالب دي (فيها `{{ .Token }}` وهو الكود 6 أرقام).

## 1) Confirm signup — الموضوع
`كود تأكيد حسابك في ونس: {{ .Token }}`

```html
<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;background:#ffffff;color:#000;padding:24px;max-width:480px;margin:auto">
  <h2 style="margin:0 0 8px">أهلاً بيك في ونس 👋</h2>
  <p style="margin:0 0 16px;color:#4a4a55">ده كود تأكيد بريدك. اكتبه في التطبيق:</p>
  <div style="font-size:34px;letter-spacing:10px;font-weight:700;text-align:center;background:#F4F4F7;border-radius:16px;padding:18px;direction:ltr">{{ .Token }}</div>
  <p style="margin:16px 0 0;color:#4a4a55;font-size:13px">الكود صالح لمدة قصيرة. لو ماطلبتش إنشاء حساب تجاهل الرسالة.</p>
</div>
```

## 2) Reset password — الموضوع
`كود استرجاع كلمة المرور: {{ .Token }}` — نفس الـ HTML مع تغيير الجملة الأولى إلى «ده كود استرجاع كلمة المرور».

## 3) Magic Link / Email change
نفس القالب مع `{{ .Token }}`.

## إعدادات مهمة
- Authentication → Providers → Email: فعّل **Confirm email**، وخلّي **OTP Length = 6** و**OTP Expiry = 3600**.
- المرسل: الافتراضي من Supabase محدود (حوالي 3 رسائل/ساعة) وغالبًا بيدخل Spam. للإنتاج فعّل **Custom SMTP** (Resend أو Brevo أو SendGrid) باسم مرسل «ونس» وعنوان من دومينك مع SPF/DKIM.

## تسجيل الدخول بجوجل
- Authentication → URL Configuration → Redirect URLs: أضف `wanas://auth-callback` (بالظبط).
- Authentication → Providers → Google: فعّله بـ Client ID / Secret من Google Cloud، وفي Google Cloud أضف Redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`.
- لازم بناء APK جديد (الـ scheme `wanas` اتضاف في app.config.ts).
