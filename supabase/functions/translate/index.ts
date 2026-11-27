import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// ترجمة ونس: Gemini (طبقة مجانية) — بتفهم العامية المصرية وبتحافظ على المنشن والإيموجي.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const NAMES: Record<string, string> = { ar: "Arabic", en: "English", fr: "French", es: "Spanish", de: "German", tr: "Turkish", ur: "Urdu", hi: "Hindi", ru: "Russian", id: "Indonesian" };
const MODELS = [Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-latest", "gemini-flash-latest", "gemini-2.5-flash"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return J({ ok: false, error: "سجّل دخولك الأول" }, 401);
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return J({ ok: false, error: "no key" }, 503);
  const { text, target } = await req.json().catch(() => ({}));
  const to = NAMES[target as string];
  if (!text || typeof text !== "string" || !to) return J({ ok: false, error: "bad request" }, 400);
  const prompt = `Translate the following text to ${to}. Keep @mentions, hashtags, links and emojis unchanged. If it is already in ${to}, return it unchanged. Return ONLY the translation.\n\n${text.slice(0, 3000)}`;
  const errs: string[] = [];
  for (const m of MODELS) {
    let r: Response;
    try { r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
      method: "POST", headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.1, maxOutputTokens: 1500, thinkingConfig: { thinkingBudget: 0 } } }),
      signal: AbortSignal.timeout(8000),
    }); } catch (e) { errs.push(m + ":" + String(e).slice(0, 60)); continue; }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) errs.push(m + ":" + r.status + " " + (d?.error?.message ?? "").slice(0, 80));
    const out = (d?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("").trim();
    if (r.ok && out) return J({ ok: true, text: out });
  }
  return J({ ok: false, error: "translate failed", detail: errs }, 502);
});
