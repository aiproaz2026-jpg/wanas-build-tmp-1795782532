import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Secrets: GEMINI_API_KEY (المفضّل — طبقة مجانية) أو ANTHROPIC_API_KEY (بديل)، وGEMINI_MODEL اختياري.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const SYSTEM = "أنت «ونس»، مساعد ودود داخل تطبيق WANAS الاجتماعي. رد بلهجة المستخدم وباختصار، وساعده في الكتابة والأفكار والأسئلة العامة.";

type Msg = { role: "user" | "assistant"; content: string };
type Result = { ok: true; text: string } | { ok: false; error: string; status: number };

// أسماء موديلات Gemini بتتغير — بنجرّب بالترتيب لحد ما واحد يرد.
const GEMINI_MODELS: string[] = [
  Deno.env.get("GEMINI_MODEL") ?? "gemini-3.8-flash",
  "gemini-3-flash-preview",
  "gemini-flash-latest",
];

async function askGeminiModel(key: string, msgs: Msg[], model: string): Promise<Result> {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      generationConfig: { maxOutputTokens: 800, temperature: 0.7 },
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: d?.error?.message ?? "فشل الاتصال بـGemini", status: 502 };
  const parts = d?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((p: { text?: string }) => p.text ?? "").join("").trim();
  if (!text) return { ok: false, error: "مفيش رد من الموديل", status: 502 };
  return { ok: true, text };
}

async function askGemini(key: string, msgs: Msg[]): Promise<Result> {
  let last: Result = { ok: false, error: "مفيش موديل متاح", status: 502 };
  for (const model of GEMINI_MODELS) {
    last = await askGeminiModel(key, msgs, model);
    if (last.ok) return last;
  }
  return last;
}

async function askAnthropic(key: string, msgs: Msg[]): Promise<Result> {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-4-5", max_tokens: 800, system: SYSTEM, messages: msgs }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: d?.error?.message ?? "فشل الاتصال بالذكاء الاصطناعي", status: 502 };
  const text = (d.content ?? []).map((c: { text?: string }) => c.text ?? "").join("").trim();
  return { ok: true, text };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return J({ error: "سجّل دخولك الأول" }, 401);

  const gemini = Deno.env.get("GEMINI_API_KEY");
  const anthropic = Deno.env.get("ANTHROPIC_API_KEY");
  if (!gemini && !anthropic) return J({ error: "مفتاح الذكاء الاصطناعي مش متضبط على السيرفر" }, 503);

  const body = await req.json().catch(() => ({}));
  const msgs: Msg[] = (Array.isArray(body.messages) ? body.messages : []).slice(-20)
    .filter((m: { role?: string; content?: string }) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m: { role: string; content: string }) => ({ role: m.role as "user" | "assistant", content: m.content.slice(0, 4000) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return J({ error: "رسالة فاضية" }, 400);

  const result = gemini ? await askGemini(gemini, msgs) : await askAnthropic(anthropic!, msgs);
  if (!result.ok) return J({ error: result.error }, result.status);
  return J({ reply: result.text, provider: gemini ? "gemini" : "anthropic" });
});
