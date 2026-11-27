import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Secrets: GEMINI_API_KEY_PRIMARY (الأساسي) ثم GEMINI_API_KEY (احتياطي تلقائي) — طبقة مجانية أو ANTHROPIC_API_KEY (بديل)، وGEMINI_MODEL اختياري.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const SYSTEM = "أنت «ونس»، مساعد ودود داخل تطبيق WANAS الاجتماعي. رد بلهجة المستخدم وباختصار، وساعده في الكتابة والأفكار والأسئلة العامة.";

type Msg = { role: "user" | "assistant"; content: string };
type Result = { ok: true; text: string } | { ok: false; error: string; status: number };


// ---- Gemini core (نسخة مضمّنة: نفس الكود في ai-chat وtranslate) ----
// ترتيب المفاتيح: GEMINI_API_KEY_PRIMARY (الجديد) ثم GEMINI_API_KEY (القديم كاحتياطي تلقائي).
const GEMINI_KEYS: string[] = [Deno.env.get("GEMINI_API_KEY_PRIMARY"), Deno.env.get("GEMINI_API_KEY")]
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
const FRIENDLY_FAIL = "حصلت مشكلة صغيرة عندنا، جرّب تاني بعد شوية.";

// أسماء موديلات Gemini بتتغير — بنجرّب بالترتيب لحد ما واحد يرد.
const GEMINI_MODELS: string[] = [Deno.env.get("GEMINI_MODEL"), "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"]
  .filter((m, i, a): m is string => !!m && a.indexOf(m) === i);

async function askGemini(msgs: Msg[]): Promise<Result> {
  const r = await geminiGenerate(GEMINI_MODELS, {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    generationConfig: { maxOutputTokens: 800, temperature: 0.7 },
  });
  if (r.ok) return r;
  return { ok: false, error: r.busy ? FRIENDLY_BUSY : FRIENDLY_FAIL, status: r.busy ? 503 : 502 };
}

async function askAnthropic(key: string, msgs: Msg[]): Promise<Result> {
  let r: Response;
  try { r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-4-5", max_tokens: 800, system: SYSTEM, messages: msgs }),
    signal: AbortSignal.timeout(20000) }); } catch { return { ok: false, error: FRIENDLY_BUSY, status: 503 }; }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: FRIENDLY_FAIL, status: 502 };
  const text = (d.content ?? []).map((c: { text?: string }) => c.text ?? "").join("").trim();
  return { ok: true, text };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return J({ error: "سجّل دخولك الأول" }, 401);

  const gemini = GEMINI_KEYS.length > 0;
  const anthropic = Deno.env.get("ANTHROPIC_API_KEY");
  if (!gemini && !anthropic) return J({ error: "مفتاح الذكاء الاصطناعي مش متضبط على السيرفر" }, 503);

  const body = await req.json().catch(() => ({}));
  const msgs: Msg[] = (Array.isArray(body.messages) ? body.messages : []).slice(-20)
    .filter((m: { role?: string; content?: string }) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m: { role: string; content: string }) => ({ role: m.role as "user" | "assistant", content: m.content.slice(0, 4000) }));
  // لازم أول رسالة تبقى user، وندمج الرسائل المتتالية من نفس الدور.
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  const merged: Msg[] = [];
  for (const m of msgs) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) last.content = `${last.content}\n${m.content}`.slice(0, 6000); else merged.push({ ...m });
  }
  if (!merged.length || merged[merged.length - 1].role !== "user") return J({ error: "رسالة فاضية" }, 400);

  // حد يومي لكل مستخدم (يحمي الحصة المجانية)
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (svc) {
    const adm = createClient(Deno.env.get("SUPABASE_URL")!, svc);
    const { data: n } = await adm.rpc("ai_usage_bump", { p_user: u.user.id, p_kind: "chat" });
    if (typeof n === "number" && n > Number(Deno.env.get("AI_CHAT_DAILY_CAP") ?? 40)) return J({ error: "وصلت للحد اليومي للمحادثة مع ونس، ارجع بكرة 🌙", code: "daily_cap" }, 429);
  }

  let result: Result = { ok: false, error: FRIENDLY_FAIL, status: 502 }; let provider = "gemini";
  if (gemini) result = await askGemini(merged);
  if (!result.ok && anthropic) { result = await askAnthropic(anthropic, merged); provider = "anthropic"; }
  if (!result.ok) return J({ error: result.error }, result.status);
  return J({ reply: result.text, provider });
});
