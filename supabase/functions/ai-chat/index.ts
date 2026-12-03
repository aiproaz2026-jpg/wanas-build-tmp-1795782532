import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Secrets: GEMINI_API_KEY_PRIMARY (الأساسي) ثم GEMINI_API_KEY (احتياطي تلقائي) — طبقة مجانية أو ANTHROPIC_API_KEY (بديل)، وGEMINI_MODEL اختياري.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const SYSTEM = "أنت «ونس»، مساعد ودود داخل تطبيق WANAS الاجتماعي. رد بلهجة المستخدم وباختصار، وساعده في الكتابة والأفكار والأسئلة العامة. التطبيق نفسه بيولّد الصور والفيديوهات: ما تقولش أبدًا إنك مش قادر تعمل صور أو فيديوهات، ولو المستخدم طلب فيديو اطلب منه يكتب وصف المقطع (مثلًا: اعملي فيديو لـ ...). قاعدة صارمة: متوصفش محتوى أي مرفق (فويس/صورة/فيديو/ملف) إلا من نص تفريغ أو وصف وصلك فعلاً. لو مفيش تفريغ أو وصف، قول بصراحة «مش قادر أسمع/أشوف المرفق ده» واطلب منه يكتب اللي فيه — ومتخترعش أي كلام أو تفاصيل من عندك أبدًا.";

type Msg = { role: "user" | "assistant"; content: string };
type Result = { ok: true; text: string; model?: string } | { ok: false; error: string; status: number };


// ---- Gemini core (نسخة مضمّنة: نفس الكود في ai-chat وtranslate) ----
// ترتيب المفاتيح: GEMINI_API_KEY_PRIMARY (الجديد) ثم GEMINI_API_KEY (القديم كاحتياطي تلقائي).
const GEMINI_KEYS: string[] = [Deno.env.get("GEMINI_API_KEY"), Deno.env.get("GEMINI_API_KEY_PRIMARY")]
  .filter((k, i, a): k is string => !!k && a.indexOf(k) === i);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = new Set([429, 500, 503, 504]);
type GRes = { ok: true; text: string; model?: string; image?: { mime: string; data: string } } | { ok: false; status: number; busy: boolean; trace: string[] };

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
          const parts = (d?.candidates?.[0]?.content?.parts ?? []) as { text?: string; inlineData?: { mimeType: string; data: string }; inline_data?: { mime_type: string; data: string } }[];
          const text = parts.map((p) => p.text ?? "").join("").trim();
          const img = parts.map((p) => p.inlineData ?? (p.inline_data ? { mimeType: p.inline_data.mime_type, data: p.inline_data.data } : null)).find((x) => x?.data);
          if (img) return { ok: true, text, model, image: { mime: img.mimeType, data: img.data } };
          if (text) return { ok: true, text, model };
          break; // رد فاضي: جرّب الموديل التالي
        }
        if (r.status === 400 && withStore) { withStore = false; trace.push("store-unsupported"); attempt--; continue; }
        status = r.status; { const eb = await r.text().catch(() => ""); let em = ""; try { em = JSON.parse(eb)?.error?.message ?? ""; } catch { em = eb; } trace.push(`k${GEMINI_KEYS.indexOf(key)}:${model}:${r.status}:${String(em).slice(0, 110)}`); }
        if (RETRYABLE.has(r.status)) { busy = true; if (attempt === 0) { await sleep(600 + Math.random() * 400); continue; } }
        break; // 400/403/404: مفتاح أو موديل غلط، انتقل للتالي
      }
    }
  }
  return { ok: false, status, busy, trace };
}
const FRIENDLY_BUSY = "ونس مزحوم دلوقتي شوية، جرّب تاني كمان دقيقة";
const FRIENDLY_FAIL = "حصلت مشكلة صغيرة عندنا، جرّب تاني بعد شوية.";

// أسماء موديلات Gemini بتتغير — بنجرّب بالترتيب لحد ما واحد يرد.
const GEMINI_MODELS: string[] = [Deno.env.get("GEMINI_MODEL"), "gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-3.8-flash", "gemini-3.7-flash", "gemini-flash-latest"]
  .filter((m, i, a): m is string => !!m && a.indexOf(m) === i);

type Att = { mime: string; data: string; name?: string };
const OK_MIME = /^(image\/(png|jpe?g|webp|heic|heif)|audio\/(mpeg|mp3|mp4|m4a|x-m4a|aac|wav|x-wav|ogg|webm|flac|3gpp|amr)|video\/(mp4|quicktime|webm|3gpp|mpeg|x-matroska)|application\/pdf|text\/(plain|csv|markdown|html)|application\/json)$/;
let lastTrace: string[] = []; const dbg: string[] = [];
async function askGemini(msgs: Msg[], atts: Att[] = []): Promise<Result> {
  const contents = msgs.map((m, i) => {
    const parts: Record<string, unknown>[] = [{ text: m.content }];
    if (i === msgs.length - 1 && m.role === "user") for (const a of atts) parts.push({ inlineData: { mimeType: a.mime, data: a.data } });
    return { role: m.role === "assistant" ? "model" : "user", parts };
  });
  const r = await geminiGenerate(GEMINI_MODELS, {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents,
    generationConfig: { maxOutputTokens: atts.length ? 1500 : 800, temperature: 0.7 },
  }, atts.length ? 90000 : 20000);
  if (r.ok) return r;
  lastTrace = (r as { trace: string[] }).trace; console.log("askGemini failed", JSON.stringify(lastTrace));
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


// ---- مزوّدين مجانيين احتياطيين (Gemini الحالي محتاج billing). أي مفتاح يتضاف في secrets بيشتغل من غير بيلد جديد. ----
const GROQ_KEY = Deno.env.get("GROQ_API_KEY"); const OR_KEY = Deno.env.get("OPENROUTER_API_KEY");
type OAIMsg = { role: string; content: string | Record<string, unknown>[] };
async function oai(url: string, key: string | undefined, model: string, messages: OAIMsg[], extra: Record<string, unknown> = {}, ms = 40000): Promise<{ ok: true; text: string; model: string } | { ok: false; note: string }> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ model, messages, max_tokens: 900, temperature: 0.7, ...extra }), signal: AbortSignal.timeout(ms) });
    if (!r.ok) return { ok: false, note: `${model}:${r.status}` };
    const d = await r.json().catch(() => ({}));
    const t = String(d?.choices?.[0]?.message?.content ?? "").trim();
    return t ? { ok: true, text: t, model: String(d?.model ?? model) } : { ok: false, note: `${model}:empty` };
  } catch { return { ok: false, note: `${model}:err` }; }
}
async function transcribeGroq(a: Att): Promise<string | null> {
  if (!GROQ_KEY) return null;
  try {
    const bin = Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0));
    const fd = new FormData(); fd.append("file", new Blob([bin], { type: a.mime }), a.name || "audio.m4a"); fd.append("model", "whisper-large-v3-turbo");
    const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { authorization: `Bearer ${GROQ_KEY}` }, body: fd, signal: AbortSignal.timeout(60000) });
    if (!r.ok) return null; const d = await r.json().catch(() => ({})); return String(d?.text ?? "").trim() || null;
  } catch { return null; }
}
// بوابة الذكاء المجانية (ai-gateway): مجموعات كلام/صورة/فيديو بتدوير تلقائي على موديلات كتير.
async function gateway(body: Record<string, unknown>): Promise<{ ok?: boolean; text?: string; none?: boolean; model?: string }> {
  try {
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/ai-gateway`, { method: "POST", headers: { authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "content-type": "application/json" }, body: JSON.stringify({ budget_ms: 45000, ...body }), signal: AbortSignal.timeout(55000) });
    return await r.json().catch(() => ({}));
  } catch { return {}; }
}
const SYS_MSG: OAIMsg = { role: "system", content: SYSTEM };
/** مسار بدون Gemini: نص/ملفات نصية دايمًا، صور/صوت لو في مفتاح Groq أو OpenRouter، الباقي بنقول صراحة إنه مش متاح. */
async function askFallback(msgs: Msg[], atts: Att[]): Promise<{ ok: true; text: string; model: string } | { ok: false; error: string; status: number }> {
  const last = msgs[msgs.length - 1]; let userText = last.content; const imgs: Att[] = []; const unread: string[] = [];
  for (const a of atts) {
    if (a.mime.startsWith("text/") || a.mime === "application/json") { try { userText += `\n\n[ملف ${a.name ?? ""}]\n` + new TextDecoder().decode(Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0))).slice(0, 9000); } catch { unread.push(a.name ?? "ملف"); } }
    else if (a.mime.startsWith("audio/")) { const gt = await gateway({ pool: "speech", audio_b64: a.data, mime: a.mime }); const t = gt.ok ? (gt.none ? "(بدون كلام)" : String(gt.text ?? "")) : await transcribeGroq(a); if (t) userText += `\n\n[تفريغ الفويس المرفق]\n${t.slice(0, 6000)}`; else unread.push("الفويس"); }
    else if (a.mime.startsWith("image/") && (GROQ_KEY || OR_KEY) && a.data.length < 5_000_000) imgs.push(a);
    else unread.push(a.mime.startsWith("image/") ? "الصورة" : a.mime.startsWith("video/") ? "الفيديو" : "الملف");
  }
  if (unread.length || imgs.length) {
    // صور/فيديو: نجرّب مجموعات الصور/الفيديو في البوابة (موديلات مجانية كتير) قبل ما نقول "مش متاح".
    const vids = atts.filter((a) => a.mime.startsWith("video/") && a.data.length < 20_000_000);
    const picAtts = atts.filter((a) => a.mime.startsWith("image/") && a.data.length < 5_000_000);
    const q = `${SYSTEM}\n\nسؤال المستخدم: ${userText}`.slice(0, 6000);
    const g = vids.length ? await gateway({ pool: "video", video_b64: vids[0].data, mime: vids[0].mime, prompt: q }) : picAtts.length ? await gateway({ pool: "image", image_b64: picAtts.map((a) => a.data), mime: picAtts[0].mime, prompt: q, private: true }) : {};
    if (g.ok && g.text) return { ok: true, text: g.text, model: `gateway:${g.model}` };
  }
  if (unread.length) return { ok: false, status: 501, error: `مش قادر أقرا ${[...new Set(unread)].join(" و")} دلوقتي: التحليل ده محتاج مزوّد ذكاء مجاني متوصّل بالسيرفر وهو مش متاح حاليًا. النص والرسم شغّالين.` };
  const hist: OAIMsg[] = msgs.slice(0, -1).map((m) => ({ role: m.role, content: m.content }));
  const userContent: OAIMsg["content"] = imgs.length ? [{ type: "text", text: userText }, ...imgs.map((a) => ({ type: "image_url", image_url: { url: `data:${a.mime};base64,${a.data}` } }))] : userText;
  const chat: OAIMsg[] = [SYS_MSG, ...hist, { role: "user", content: userContent }];
  const notes: string[] = [];
  if (GROQ_KEY) for (const m of imgs.length ? ["meta-llama/llama-4-scout-17b-16e-instruct"] : ["llama-3.3-70b-versatile", "meta-llama/llama-4-scout-17b-16e-instruct"]) {
    const r = await oai("https://api.groq.com/openai/v1/chat/completions", GROQ_KEY, m, chat); if (r.ok) return { ok: true, text: r.text, model: `groq:${r.model}` }; notes.push(r.note);
  }
  if (OR_KEY) for (const m of imgs.length ? ["google/gemma-3-27b-it:free", "meta-llama/llama-3.2-11b-vision-instruct:free"] : ["meta-llama/llama-3.3-70b-instruct:free", "google/gemma-3-27b-it:free"]) {
    const r = await oai("https://openrouter.ai/api/v1/chat/completions", OR_KEY, m, chat); if (r.ok) return { ok: true, text: r.text, model: `openrouter:${r.model}` }; notes.push(r.note);
  }
  if (!imgs.length) {
    const flat: OAIMsg[] = chat.map((m) => ({ role: m.role, content: typeof m.content === "string" ? m.content : userText })); // حد Pollinations المجاني 16 ألف حرف
    while (JSON.stringify(flat).length > 14000 && flat.length > 2) flat.splice(1, 1);
    const r = await oai("https://text.pollinations.ai/openai", undefined, "openai", flat); if (r.ok) return { ok: true, text: r.text, model: `pollinations:${r.model}` }; notes.push(r.note);
  }
  console.log("fallback failed", notes.join(" | ")); dbg.push(...notes);
  return { ok: false, status: 502, error: FRIENDLY_FAIL };
}

const IMAGE_MODELS = ["gemini-3.1-flash-image", "gemini-2.5-flash-image"];
function b64(buf: ArrayBuffer): string { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }

async function cfFlux(prompt: string, trace: string[]): Promise<{ mime: string; data: string; via: string } | null> {
  const acc = Deno.env.get("CF_ACCOUNT_ID"), tok = Deno.env.get("CF_API_TOKEN");
  if (!acc || !tok) return null;
  try {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/ai/run/@cf/black-forest-labs/flux-1-schnell`, { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify({ prompt: prompt.slice(0, 2000), steps: 4 }), signal: AbortSignal.timeout(40000) });
    const j = await r.json().catch(() => ({} as { result?: { image?: string } }));
    const img = (j as { result?: { image?: string } }).result?.image;
    if (!r.ok || !img) { trace.push(`cf-flux:${r.status}`); return null; }
    return { mime: "image/jpeg", data: img, via: "cloudflare:flux-1-schnell" };
  } catch { trace.push("cf-flux:err"); return null; }
}
async function hfFlux(prompt: string, trace: string[]): Promise<{ mime: string; data: string; via: string } | null> {
  const H = "https://black-forest-labs-flux-1-schnell.hf.space";
  const hfk = Deno.env.get("HF_TOKEN");
  try {
    const c = await fetch(`${H}/gradio_api/call/infer`, { method: "POST", headers: { "content-type": "application/json", ...(hfk ? { authorization: `Bearer ${hfk}` } : {}) }, body: JSON.stringify({ data: [prompt.slice(0, 500), 0, true, 768, 768, 4] }), signal: AbortSignal.timeout(15000) });
    const { event_id } = await c.json().catch(() => ({} as { event_id?: string }));
    if (!c.ok || !event_id) { trace.push(`hf-flux:${c.status}`); return null; }
    const r = await fetch(`${H}/gradio_api/call/infer/${event_id}`, { headers: hfk ? { authorization: `Bearer ${hfk}` } : {}, signal: AbortSignal.timeout(45000) });
    const txt = await r.text();
    const m = txt.match(/event: complete\s*data: (.*)/);
    if (!m) { trace.push("hf-flux:" + (txt.includes("event: error") ? "error" : "no-complete")); return null; }
    const url = JSON.parse(m[1])?.[0]?.url as string | undefined;
    if (!url) { trace.push("hf-flux:no-url"); return null; }
    const img = await fetch(url, { signal: AbortSignal.timeout(20000) });
    const ct = (img.headers.get("content-type") ?? "image/webp").split(";")[0];
    if (!img.ok || !ct.startsWith("image/")) { trace.push(`hf-flux:img:${img.status}`); return null; }
    return { mime: ct, data: b64(await img.arrayBuffer()), via: "hf-space:FLUX.1-schnell" };
  } catch { trace.push("hf-flux:err"); return null; }
}
async function horde(prompt: string, trace: string[]): Promise<{ mime: string; data: string; via: string } | null> {
  const H = { "apikey": "0000000000", "content-type": "application/json", "Client-Agent": "wanas:1:app" };
  try {
    const s = await fetch("https://stablehorde.net/api/v2/generate/async", { method: "POST", headers: H, body: JSON.stringify({ prompt: prompt.slice(0, 500), params: { width: 512, height: 512, steps: 20, n: 1 }, nsfw: false, censor_nsfw: true, r2: true }), signal: AbortSignal.timeout(15000) });
    const sj = await s.json().catch(() => ({}));
    if (!s.ok || !sj.id) { trace.push(`horde:${s.status}`); return null; }
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      await sleep(3000);
      const c = await (await fetch(`https://stablehorde.net/api/v2/generate/check/${sj.id}`, { headers: H, signal: AbortSignal.timeout(10000) })).json().catch(() => ({}));
      if (c.faulted) { trace.push("horde:faulted"); return null; }
      if (c.done) {
        const st = await (await fetch(`https://stablehorde.net/api/v2/generate/status/${sj.id}`, { headers: H, signal: AbortSignal.timeout(15000) })).json().catch(() => ({}));
        const g = st?.generations?.[0]; if (!g?.img || g.censored) { trace.push("horde:no-img"); return null; }
        const img = await fetch(g.img, { signal: AbortSignal.timeout(20000) }); if (!img.ok) { trace.push(`horde:img:${img.status}`); return null; }
        return { mime: (img.headers.get("content-type") ?? "image/webp").split(";")[0], data: b64(await img.arrayBuffer()), via: "ai-horde" };
      }
    }
    trace.push("horde:timeout"); return null;
  } catch { trace.push("horde:err"); return null; }
}
/** توليد صورة: Gemini أولًا، ثم Pollinations (flux ثم turbo)، من غير أي خدمة مدفوعة. بنرجّع اسم المزوّد/الموديل اللي اشتغل فعلًا. */
/** يحوّل طلب المستخدم (عربي/عامية) لوصف إنجليزي واضح للصورة، من غير كلمات الأمر («اعملي صورة»). لو فشل نرجع النص الأصلي. */
async function toEnglishPrompt(text: string): Promise<string> {
  try {
    const r = await askGemini([{ role: "user", content: `Rewrite this image request as ONE detailed English prompt for a text-to-image model. Describe only the subject, setting, lighting and style, drop request words like "make me a picture of". Keep the exact subject, gender and place the user asked for. Output only the prompt, no quotes.\n\nRequest: ${text.slice(0, 600)}` }], []);
    const t = (r.ok ? r.text : "").trim().replace(/^["'`]+|["'`]+$/g, "");
    if (t && t.length > 8 && t.length < 900) return t;
  } catch { /* نكمّل بالأصل */ }
  return text;
}
async function genImage(prompt: string): Promise<{ mime: string; data: string; via: string } | null> {
  const trace: string[] = [];
  { const c1 = await cfFlux(prompt, trace); if (c1) return c1; const h1 = await hfFlux(prompt, trace); if (h1) return h1; }
  if (GEMINI_KEYS.length) {
    const r = await geminiGenerate(IMAGE_MODELS, { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["TEXT", "IMAGE"] } }, 20000);
    if (r.ok && r.image) return { ...r.image, via: `gemini:${r.model}` };
    trace.push(r.ok ? "gemini:no-image" : `gemini:${(r as { trace: string[] }).trace.join(",")}`);
  }
  for (const model of ["", "flux"]) {
    try {
      const r = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 500))}?${model ? `model=${model}&` : ""}width=768&height=768&nologo=true&seed=${Math.floor(Math.random() * 1e6)}`, { signal: AbortSignal.timeout(25000) });
      const ct = r.headers.get("content-type") ?? "";
      if (r.ok && ct.startsWith("image/")) { const buf = await r.arrayBuffer(); if (buf.byteLength > 2000) return { mime: ct.split(";")[0], data: b64(buf), via: `pollinations:${model || "default"}` }; }
      trace.push(`pollinations:${model || "default"}:${r.status}`); await sleep(1500);
    } catch { trace.push(`pollinations:${model || "default"}:err`); }
  }
  { const h2 = await horde(prompt, trace); if (h2) return h2; }
  console.log("genImage failed", trace.join(" | ")); dbg.push(...trace);
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return J({ error: "سجّل دخولك الأول" }, 401);

  const gemini = GEMINI_KEYS.length > 0;
  const anthropic = Deno.env.get("ANTHROPIC_API_KEY");
  if (!gemini && !anthropic && !GROQ_KEY && !OR_KEY && !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return J({ error: "مفتاح الذكاء الاصطناعي مش متضبط على السيرفر" }, 503);

  const body = await req.json().catch(() => ({}));
  const atts: Att[] = (Array.isArray(body.attachments) ? body.attachments : []).slice(0, 4).filter((a: Att) => a && typeof a.data === "string" && typeof a.mime === "string" && OK_MIME.test(a.mime));
  if (atts.reduce((n, a) => n + a.data.length, 0) > 24_000_000) return J({ error: "المرفقات كبيرة. ابعت ملف أصغر (لحد حوالي 15 ميجا)." }, 413);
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
    if (typeof n === "number" && n > Number(Deno.env.get("AI_CHAT_DAILY_CAP") ?? 40)) return J({ error: "وصلت للحد اليومي للمحادثة مع ونس، ارجع بكرة", code: "daily_cap" }, 429);
  }

  if (body.mode === "image") {
    const g = await genImage(await toEnglishPrompt(merged[merged.length - 1].content));
    if (!g) return J({ error: "مقدرتش أعمل الصورة دلوقتي، جرّب وصف تاني أو بعد شوية.", ...((body.debug && Deno.env.get("WANAS_DEBUG") === "1") ? { trace: dbg } : {}) }, 502);
    return J({ reply: "(صورة)", image: { mime: g.mime, data: g.data }, provider: g.via });
  }
  let result: Result = { ok: false, error: FRIENDLY_FAIL, status: 502 }; let provider = "gemini";
  if (gemini) result = await askGemini(merged, atts);
  if (!result.ok) { const fb = await askFallback(merged, atts); if (fb.ok) return J({ reply: fb.text, provider: fb.model }); if (!anthropic || atts.length) return J({ error: fb.error, ...((body.debug && Deno.env.get("WANAS_DEBUG") === "1") ? { trace: dbg } : {}) }, fb.status); }
  if (!result.ok && anthropic) { result = await askAnthropic(anthropic, merged); provider = "anthropic"; }
  if (!result.ok) return J({ error: result.error, ...((body.debug && Deno.env.get("WANAS_DEBUG") === "1") ? { trace: lastTrace } : {}) }, result.status);
  return J({ reply: result.text, provider: `${provider}${result.model ? ":" + result.model : ""}` });
});
