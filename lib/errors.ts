/**
 * يطلّع رسالة مفهومة من أي نوع خطأ.
 * أخطاء Supabase (PostgrestError / StorageError) مش instanceof Error، فكان التطبيق
 * بيعرض "جرّب تاني" بدل السبب الحقيقي.
 */
const RULES: [RegExp, string][] = [
  [/network request failed|failed to fetch|network error|timeout|timed out|ECONN|offline/i, "الإنترنت واقف أو ضعيف. اتأكد من الاتصال وجرّب تاني."],
  [/row-level security|violates row|permission denied|not authorized|forbidden|42501|403/i, "مش مسموحلك بالعملية دي دلوقتي."],
  [/duplicate key|already exists|unique constraint|23505/i, "ده موجود قبل كده."],
  [/jwt|token.*expired|not authenticated|invalid login|session/i, "الجلسة خلصت. سجّل دخول تاني."],
  [/rate limit|too many|429/i, "عملت محاولات كتير. استنى شوية وجرّب تاني."],
  [/payload too large|file.*(size|large)|413/i, "الملف كبير أوي. جرّب ملف أصغر."],
  [/not found|404|PGRST116/i, "مش لاقيين الحاجة دي. ممكن تكون اتمسحت."],
  [/violates foreign key|23503/i, "العملية دي مرتبطة ببيانات تانية مش موجودة."],
  [/5\d\d|internal server|unavailable|edge function/i, "في مشكلة عندنا. جرّب بعد شوية."],
];
/** يحوّل أي رسالة خام (إنجليزي/تقنية) لجملة مصرية مفهومة. العربي بيعدّي زي ما هو. */
export function friendlyMessage(raw: string): string {
  const m = String(raw ?? "");
  if (!m) return m;
  const latin = (m.match(/[A-Za-z]/g) || []).length;
  const arabic = (m.match(/[\u0600-\u06FF]/g) || []).length;
  if (arabic >= latin) return m;
  for (const [re, out] of RULES) if (re.test(m)) return out;
  return "حصلت مشكلة غير متوقعة. جرّب تاني.";
}
export function errorMessage(e: unknown, fallback = "جرّب تاني"): string {
  return friendlyMessage(rawErrorMessage(e, fallback));
}
function rawErrorMessage(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message) return e.message;
  if (e && typeof e === "object") {
    const o = e as { message?: unknown; error_description?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    const parts = [o.message, o.error_description, o.details, o.hint].filter((v): v is string => typeof v === "string" && v.length > 0);
    if (parts.length) return parts.join(" — ") + (typeof o.code === "string" ? ` (${o.code})` : "");
  }
  if (typeof e === "string" && e) return e;
  return fallback;
}
