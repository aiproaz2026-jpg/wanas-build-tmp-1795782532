import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// توكن مؤقت لجلسة Gemini Live (كلام-لكلام) — التطبيق بيتصل بـWebSocket مباشرة من غير ما يشيل مفتاح الـAPI.
// POST (بتوكن المستخدم) { model?, minutes? } -> { ok, token, model, expiresAt }
// الطبقة المجانية: input/output صوت «Free of charge» بدون كارت، والحدود لكل مشروع وبتظهر في AI Studio.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const env = (k: string) => Deno.env.get(k) || undefined;
const DEFAULT_MODEL = "gemini-3.8-live";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return J({ error: "method" }, 405);
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const anon = createClient(env("SUPABASE_URL")!, env("SUPABASE_ANON_KEY")!);
  const { data: u } = await anon.auth.getUser(token);
  const uid = u?.user?.id;
  if (!uid) return J({ error: "auth" }, 401);
  const key = env("GEMINI_API_KEY_PRIMARY") ?? env("GEMINI_API_KEY");
  if (!key) return J({ ok: false, error: "المحرك مش متاح دلوقتي", reason: "nokey" }, 503);

  let b: { model?: string; minutes?: number } = {};
  try { b = await req.json(); } catch { /* فاضي */ }
  const model = typeof b.model === "string" && /^gemini-[a-z0-9.\-]+live[a-z0-9.\-]*$/.test(b.model) ? b.model : DEFAULT_MODEL;
  const minutes = Math.min(Math.max(Number(b.minutes) || 30, 1), 60);

  const admin = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!);
  // حد أدنى للأمان: مفيش مكالمات لا نهائية على حساب المشروع
  const { data: okRate } = await admin.rpc("sec_rate_hit", { p_key: `live:${uid}`, p_max: 30, p_window_seconds: 3600 });
  if (okRate === false) return J({ ok: false, error: "كتير أوي، جرّب بعد شوية", reason: "rate" }, 429);

  const now = Date.now();
  const body = {
    uses: 1,
    expireTime: new Date(now + minutes * 60_000).toISOString(),
    newSessionExpireTime: new Date(now + 2 * 60_000).toISOString(),
  };
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = String((d as { error?: { message?: string } })?.error?.message ?? "").slice(0, 160);
      return J({ ok: false, error: "المحرك مش متاح دلوقتي", reason: `google:${r.status}`, detail: msg }, r.status === 429 ? 429 : 502);
    }
    const t = String((d as { name?: string })?.name ?? "");
    if (!t) return J({ ok: false, error: "المحرك مش متاح دلوقتي", reason: "empty" }, 502);
    return J({ ok: true, token: t, model, expiresAt: body.expireTime });
  } catch (e) {
    return J({ ok: false, error: "المحرك مش متاح دلوقتي", reason: String((e as Error)?.message ?? e).slice(0, 120) }, 502);
  }
});
