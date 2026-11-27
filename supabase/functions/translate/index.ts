import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// ترجمة ونس: Gemini (طبقة مجانية) مع كاش في جدول ai_cache وتحويل تلقائي بين المفاتيح.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const NAMES: Record<string, string> = {"ar": "Arabic", "en": "English", "fr": "French", "es": "Spanish", "de": "German", "tr": "Turkish", "ur": "Urdu", "hi": "Hindi", "ru": "Russian", "id": "Indonesian", "pt": "Portuguese", "it": "Italian", "nl": "Dutch", "fa": "Persian", "zh": "Chinese (Simplified)", "ja": "Japanese", "ko": "Korean", "pl": "Polish", "ckb": "Central Kurdish (Sorani)", "am": "Amharic", "he": "Hebrew", "bn": "Bengali", "vi": "Vietnamese", "th": "Thai", "ms": "Malay", "sw": "Swahili", "uk": "Ukrainian", "ro": "Romanian", "el": "Greek", "cs": "Czech", "hu": "Hungarian", "sv": "Swedish", "no": "Norwegian", "da": "Danish", "fi": "Finnish", "bg": "Bulgarian", "sr": "Serbian", "hr": "Croatian", "sk": "Slovak", "ta": "Tamil", "te": "Telugu", "mr": "Marathi", "gu": "Gujarati", "kn": "Kannada", "ml": "Malayalam", "pa": "Punjabi", "ne": "Nepali", "si": "Sinhala", "my": "Burmese", "km": "Khmer", "fil": "Filipino", "af": "Afrikaans", "so": "Somali", "ha": "Hausa", "yo": "Yoruba", "zu": "Zulu", "az": "Azerbaijani", "ka": "Georgian", "hy": "Armenian", "kk": "Kazakh", "uz": "Uzbek", "ps": "Pashto", "sd": "Sindhi", "fusha": "Modern Standard Arabic (Fusha)", "masri": "Egyptian colloquial Arabic (Masri)", "khaligi": "Gulf colloquial Arabic (Khaligi)", "shami": "Levantine colloquial Arabic (Shami)"};
const MODELS: string[] = [Deno.env.get("GEMINI_MODEL"), "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"]
  .filter((m, i, a): m is string => !!m && a.indexOf(m) === i);

// ---- Gemini core (نسخة مضمّنة: نفس الكود في ai-chat وtranslate) ----
// ترتيب المفاتيح: GEMINI_API_KEY_PRIMARY (الجديد) ثم GEMINI_API_KEY (القديم كاحتياطي تلقائي).
const GEMINI_KEYS: string[] = [Deno.env.get("GEMINI_API_KEY"), Deno.env.get("GEMINI_API_KEY_PRIMARY")]
  .filter((k, i, a): k is string => !!k && a.indexOf(k) === i);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = new Set([429, 500, 503, 504]);
type GRes = { ok: true; text: string } | { ok: false; status: number; busy: boolean; trace: string[] };

/** يجرّب كل مفتاح × كل موديل. على 429/503: إعادة محاولة بتأخير تصاعدي، وبعدها المفتاح/الموديل التالي. */
async function geminiGenerate(models: string[], body: Record<string, unknown>, timeoutMs = 20000): Promise<GRes> {
  let busy = false, status = 502; const trace: string[] = [];
  let withStore = true; // store:false = Google ما يخزّنش الطلب في سجلات المشروع (لو الحقل مش مدعوم بنرجع من غيره)
  for (const key of GEMINI_KEYS) {
    for (const model of models) {
      for (let attempt = 0; attempt < 2; attempt++) {
        let r: Response;
        try {
          r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: "POST", headers: { "x-goog-api-key": key, "content-type": "application/json" },
            body: JSON.stringify(withStore ? { ...body, store: false } : body), signal: AbortSignal.timeout(timeoutMs),
          });
        } catch { status = 504; busy = true; trace.push(`${model}:timeout`); break; }
        if (r.ok) {
          const d = await r.json().catch(() => ({}));
          const text = (d?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("").trim();
          if (text) return { ok: true, text };
          break; // رد فاضي: جرّب الموديل التالي
        }
        if (r.status === 400 && withStore) { withStore = false; trace.push("store-unsupported"); attempt--; continue; }
        status = r.status; trace.push(`k${GEMINI_KEYS.indexOf(key)}:${model}:${r.status}`);
        if (RETRYABLE.has(r.status)) { busy = true; if (attempt === 0) { await sleep(600 + Math.random() * 400); continue; } }
        break; // 400/403/404: مفتاح أو موديل غلط، انتقل للتالي
      }
    }
  }
  return { ok: false, status, busy, trace };
}
const FRIENDLY_BUSY = "ونس مزحوم دلوقتي شوية، جرّب تاني كمان دقيقة 🙏";

/** احتياطي مجاني بدون مفتاح (Pollinations) لما Gemini يخلص الكوتة. النص بيخرج لخدمة عامة، فاستخدامه محدود بمحتوى مش خاص. */
async function freeFallback(system: string, user: string, timeoutMs = 20000): Promise<string | null> {
  if (Deno.env.get("FREE_FALLBACK") === "off") return null;
  try {
    const r = await fetch("https://text.pollinations.ai/openai", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "openai", messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: user }] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    const d = await r.json().catch(() => ({}));
    const t = String(d?.choices?.[0]?.message?.content ?? "").trim();
    return t || null;
  } catch { return null; }
}

const FRIENDLY_FAIL = "حصلت مشكلة صغيرة عندنا، جرّب تاني بعد شوية.";

async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return J({ ok: false, error: "سجّل دخولك الأول" }, 401);
  const { text, target, source } = await req.json().catch(() => ({}));
  const to = NAMES[target as string];
  if (!text || typeof text !== "string" || !to) return J({ ok: false, error: "bad request" }, 400);
  const clean = text.slice(0, 3000);

  // خصوصية: مفيش كاش ولا تخزين لنص الترجمة على السيرفر (قرار المالك). الكاش المحلي على الجهاز بس.
  const admin = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
    ? createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!) : null;
  const from = typeof source === "string" && NAMES[source] ? NAMES[source] : "";
  if (!GEMINI_KEYS.length && Deno.env.get("FREE_FALLBACK") === "off") return J({ ok: false, error: "no key" }, 503);

  const prompt = `Translate the following text${from ? ` from ${from}` : ""} to ${to}. Keep @mentions, hashtags, links and emojis unchanged. If it is already in ${to}, return it unchanged. Return ONLY the translation.\n\n${clean}`;
  if (admin) { // حد يومي لكل مستخدم للترجمة غير المخزنة
    const { data: n } = await admin.rpc("ai_usage_bump", { p_user: u.user.id, p_kind: "translate" });
    if (typeof n === "number" && n > Number(Deno.env.get("AI_TRANSLATE_DAILY_CAP") ?? 300)) return J({ ok: false, error: "وصلت للحد اليومي للترجمة", code: "daily_cap" }, 429);
  }
  const res = await geminiGenerate(MODELS, {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 1500 },
  }, 8000);
  if (!res.ok) {
    const fb = await freeFallback("You are a translation engine. Output only the translation.", prompt);
    if (fb) return J({ ok: true, text: fb, via: "fallback" });
  }
  if (!res.ok) return J({ ok: false, error: res.busy ? FRIENDLY_BUSY : FRIENDLY_FAIL, busy: res.busy }, res.busy ? 503 : 502);
  return J({ ok: true, text: res.text });
});
