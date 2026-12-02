/**
 * supabase-js بيمسح الجلسة لو تجديد التوكن رجّع أي خطأ "مش مؤقت" (زي 429 أو 400 غريب) والـaccess token منتهي.
 * هنا بنفرّق: بس رفض السيرفر الحقيقي (التوكن اتسحب/اتحذف/اتستخدم) = خروج. أي حاجة تانية (ضغط، 429، 5xx،
 * خطأ مش مفهوم) بنحوّلها لخطأ مؤقت عشان الجلسة تفضل محفوظة ويتجدد تاني بعدين.
 */
const DEFINITIVE_CODES = new Set([
  "refresh_token_not_found",
  "refresh_token_already_used",
  "session_not_found",
  "session_expired",
  "user_not_found",
  "user_banned",
  "invalid_grant",
]);

export const isRefreshRequest = (input: unknown): boolean => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as { url?: string } | null)?.url ?? "";
  return /\/auth\/v1\/token\?(?:[^#]*&)?grant_type=refresh_token/.test(url) || /\/token\?grant_type=refresh_token/.test(url);
};

export function withRefreshGuard(base: typeof fetch): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const res = await base(input, init);
    if (res.ok || !isRefreshRequest(input)) return res;
    let code = "";
    try {
      const body = (await res.clone().json()) as { error_code?: string; code?: string | number; error?: string; msg?: string; message?: string };
      code = String(body.error_code ?? body.code ?? body.error ?? "");
      const text = `${body.msg ?? ""} ${body.message ?? ""}`.toLowerCase();
      if (!code && /refresh token (not found|is not valid|already used)|invalid refresh token/.test(text)) code = "refresh_token_not_found";
    } catch { /* body مش JSON: مؤقت */ }
    if (res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408 && DEFINITIVE_CODES.has(code)) return res;
    return new Response(JSON.stringify({ message: "temporary refresh failure", error_code: "temporary_refresh_failure" }), {
      status: 503,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}
