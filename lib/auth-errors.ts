export function authErrorMessage(error: unknown, fallback = "حصلت مشكلة، جرّب تاني."): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (/error sending confirmation email|error sending recovery email|error sending (magic link|email)/i.test(message)) {
    return "إعداد البريد على الخادم مش مظبوط، فمقدرناش نبعت الرسالة. كلّمنا بعد ما يتظبط مزوّد البريد، وحاول تاني.";
  }
  if (/application-specific password|badcredentials|username and password not accepted/i.test(message)) {
    return "مزوّد البريد رافض بيانات الدخول. لازم إعداد SMTP على الخادم يتصحح قبل ما الأكواد توصل.";
  }
  if (/email address not authorized/i.test(message)) {
    return "خدمة البريد الحالية مش مسموح لها تبعت لعنوان Gmail ده. لازم يتربط مزوّد SMTP مخصص في Supabase.";
  }
  if (/rate limit|too many requests|email rate limit|security purposes|you can only request this after|over_email_send_rate_limit/i.test(message)) {
    const wait = message.match(/after (\d+) seconds?/i);
    return wait ? `استنى ${wait[1]} ثانية وجرّب تاني (حماية من الطلبات الكتير).` : "طلبات إرسال الأكواد كتير دلوقتي. استنى شوية وجرب تاني.";
  }
  if (/user already registered|already registered|already been registered|email exists/i.test(message)) {
    return "الإيميل ده متسجل قبل كده. جرّب تدخل بيه، أو استخدم «نسيت كلمة المرور».";
  }
  if (/invalid email|unable to validate email|invalid format/i.test(message)) {
    return "الإيميل مش مظبوط. راجع الكتابة وجرّب تاني.";
  }
  if (/password should be at least|weak password|password is too short/i.test(message)) {
    return "كلمة المرور قصيرة. خليها ٦ حروف أو أرقام على الأقل.";
  }
  if (/signups? (are )?(not allowed|disabled)/i.test(message)) {
    return "التسجيل مقفول دلوقتي. جرّب تاني بعد شوية.";
  }
  if (/(token|otp|code).*(invalid|expired|used)|((invalid|expired|used).*(token|otp|code))/i.test(message)) {
    return "الكود غير صحيح أو انتهت صلاحيته. راجع آخر رسالة واطلب كود جديد لو لزم.";
  }
  // مفيش إنجليزي للمستخدم: لو الرسالة مش عربية بنرجّع الرسالة العربية الافتراضية.
  return /[\u0600-\u06FF]/.test(message) ? message : fallback;
}
