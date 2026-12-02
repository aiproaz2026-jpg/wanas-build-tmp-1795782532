import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// ai-job-worker: يعالج صفوف public.ai_jobs (chat / image / video) على السيرفر حتى لو التطبيق اتقفل.
// الاستدعاء: {job_id?} يعالج مهمة واحدة الآن، من غير job_id يعالج لحد 5 مهام queued/running. (verify_jwt=false، المفتاح service-role جوّه الدالة)
// الكود تحت منسوخ من ai-chat وai-video (من غير تعديلهم) مع تعديل بسيط: المزوّدين بيشتغلوا من غير مستخدم مسجّل.
const AGNES = Deno.env.get("AGNES_API_KEY"); const BIG = Deno.env.get("BIGMODEL_API_KEY");
const REP = Deno.env.get("REPLICATE_API_TOKEN");
const NOV = Deno.env.get("NOVAI_API_KEY");
const AG_BASE = "https://apihub.agnes-ai.com";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-push-secret" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const SYSTEM = "أنت «ونس»، مساعد ودود داخل تطبيق WANAS الاجتماعي. رد بلهجة المستخدم وباختصار، وساعده في الكتابة والأفكار والأسئلة العامة. التطبيق نفسه بيولّد الصور والفيديوهات: ما تقولش أبدًا إنك مش قادر تعمل صور أو فيديوهات، ولو المستخدم طلب فيديو اطلب منه يكتب وصف المقطع (مثلًا: اعملي فيديو لـ ...).";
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
    const g = vids.length ? await gateway({ pool: "video", video_b64: vids[0].data, mime: vids[0].mime, prompt: q }) : picAtts.length ? await gateway({ pool: "image", image_b64: picAtts.map((a) => a.data), mime: picAtts[0].mime, prompt: q }) : {};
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
async function toVideoPrompt(text: string): Promise<string> {
  try {
    const r = await askGemini([{ role: "user", content: `Rewrite this video request as ONE detailed English prompt for a text-to-video model (one sentence, 25-45 words). Describe the exact subject, what it is doing (the motion), the setting, lighting and camera. Keep the exact subject, gender, action and place the user asked for. Drop request words like "make me a video of". Output only the prompt, no quotes.\n\nRequest: ${text.slice(0, 600)}` }], []);
    const t = (r.ok ? r.text : "").trim().replace(/^["'`]+|["'`]+$/g, "");
    if (t && t.length > 12 && t.length < 700) return t;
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


const LTX = "https://lightricks-ltx-video-distilled.hf.space";
// LTX-Video (Space مجاني على HF): بيتولّد في 4-15 ثانية، بنحمّل الـmp4 فورًا ونخزّنه في bucket chat-media (public)، والرد بيرجّع id جاهز "done:<url>"
async function ltxTry(prompt: string, secs: number, token: string | null, uid: string): Promise<{ id?: string; note: string }> {
  const tag = token ? "ltx-tok" : "ltx";
  const hd: Record<string, string> = { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) };
  try {
    const c = await fetch(`${LTX}/gradio_api/call/text_to_video`, { method: "POST", headers: hd, body: JSON.stringify({ data: [prompt, "worst quality, inconsistent motion, blurry, jittery, distorted", null, null, 512, 704, "text-to-video", secs, 9, Math.floor(Math.random() * 1e6), true, 1, true] }), signal: AbortSignal.timeout(15000) });
    const { event_id } = await c.json().catch(() => ({} as { event_id?: string }));
    if (!c.ok || !event_id) return { note: `${tag}:${c.status}` };
    const r = await fetch(`${LTX}/gradio_api/call/text_to_video/${event_id}`, { headers: token ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(75000) });
    const txt = await r.text();
    const m = txt.match(/event: complete\s*data: (.*)/);
    if (!m) return { note: `${tag}:${txt.includes("event: error") ? "error" : "no-complete"}` };
    const url = JSON.parse(m[1])?.[0]?.video?.url as string | undefined;
    if (!url) return { note: `${tag}:no-url` };
    const v = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(30000) });
    if (!v.ok) return { note: `${tag}:dl:${v.status}` };
    const buf = new Uint8Array(await v.arrayBuffer());
    const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!svc || buf.length < 1000) return { note: `${tag}:nostore` };
    const adm = createClient(Deno.env.get("SUPABASE_URL")!, svc);
    const path = `ai-video/${uid}/${Date.now()}.mp4`;
    const up = await adm.storage.from("chat-media").upload(path, buf, { contentType: "video/mp4", upsert: false });
    if (up.error) return { note: `${tag}:store:${up.error.message.slice(0, 60)}` };
    const pub = adm.storage.from("chat-media").getPublicUrl(path).data.publicUrl;
    return { id: `done:${pub}`, note: "ok" };
  } catch { return { note: `${tag}:err` }; }
}
async function startNov(prompt: string): Promise<{ id?: string; note: string }> {
  if (!NOV) return { note: "nov:nokey" };
  try {
    const r = await fetch("https://aiapi-pro.com/v1/video/generations", { method: "POST", headers: { authorization: `Bearer ${NOV}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "cogvideox-flash", prompt, resolution: "720p", duration: 6 }), signal: AbortSignal.timeout(30000) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.id) return { id: `nov:${d.id}`, note: "ok" };
    return { note: `nov:${r.status}` };
  } catch { return { note: "nov:err" }; }
}
async function storeMp4(url: string, uid: string): Promise<string | null> {
  try {
    const v = await fetch(url, { signal: AbortSignal.timeout(40000) });
    if (!v.ok) return null;
    const buf = new Uint8Array(await v.arrayBuffer()); const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!svc || buf.length < 1000) return null;
    const adm = createClient(Deno.env.get("SUPABASE_URL")!, svc); const path = `ai-video/${uid}/${Date.now()}.mp4`;
    const up = await adm.storage.from("chat-media").upload(path, buf, { contentType: "video/mp4" });
    return up.error ? null : adm.storage.from("chat-media").getPublicUrl(path).data.publicUrl;
  } catch { return null; }
}
const ANIM = "https://bytedance-animatediff-lightning.hf.space";
// AnimateDiff-Lightning (HF، مجاني، مقاطع قصيرة ~1.6 ثانية): كملاذ أخير قبل Agnes/BigModel
async function animTry(prompt: string, token: string | null, uid: string): Promise<{ id?: string; note: string }> {
  const tag = token ? "anim-tok" : "anim";
  const ah: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  try {
    const c = await fetch(`${ANIM}/call/generate_image`, { method: "POST", headers: { "content-type": "application/json", ...ah }, body: JSON.stringify({ data: [prompt, "epiCRealism", "", 4] }), signal: AbortSignal.timeout(15000) });
    const { event_id } = await c.json().catch(() => ({} as { event_id?: string }));
    if (!c.ok || !event_id) return { note: `${tag}:${c.status}` };
    const r = await fetch(`${ANIM}/call/generate_image/${event_id}`, { headers: ah, signal: AbortSignal.timeout(75000) });
    const txt = await r.text(); const m = txt.match(/event: complete\s*data: (.*)/);
    if (!m) return { note: `${tag}:${txt.includes("event: error") ? "error" : "no-complete"}` };
    const d0 = JSON.parse(m[1])?.[0]; const url = (d0?.video?.url ?? d0?.url) as string | undefined;
    if (!url) return { note: `${tag}:no-url` };
    const fixed = url.replace(/^.*?\/file=/, `${ANIM}/file=`);
    const pub = await storeMp4(fixed, uid);
    return pub ? { id: `done:${pub}`, note: "ok" } : { note: `${tag}:store` };
  } catch { return { note: `${tag}:err` }; }
}
async function startRep(prompt: string): Promise<{ id?: string; note: string }> {
  if (!REP) return { note: "rep:nokey" };
  try {
    const r = await fetch("https://api.replicate.com/v1/models/minimax/video-01/predictions", { method: "POST", headers: { authorization: `Bearer ${REP}`, "content-type": "application/json" }, body: JSON.stringify({ input: { prompt } }), signal: AbortSignal.timeout(30000) });
    const d = await r.json().catch(() => ({}));
    if ((r.status === 201 || r.status === 200 || r.status === 202) && d.id) return { id: `rep:${d.id}`, note: "ok" };
    return { note: `rep:${r.status}` };
  } catch { return { note: "rep:err" }; }
}
async function startAgnes(prompt: string, seconds: string): Promise<{ id?: string; note: string }> {
  try {
    const r = await fetch(`${AG_BASE}/v1/videos`, { method: "POST", headers: { authorization: `Bearer ${AGNES}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "agnes-video-2.5-flash", prompt, seconds, mode: "text", size: "720P", aspect_ratio: "16:9" }), signal: AbortSignal.timeout(30000) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.video_id) return { id: `agnes:${d.video_id}`, note: "ok" };
    return { note: `agnes:${r.status}:${String(d?.error?.message ?? d?.message ?? "").slice(0, 100)}` };
  } catch { return { note: "agnes:err" }; }
}
async function startBig(prompt: string): Promise<{ id?: string; note: string }> {
  try {
    const r = await fetch("https://open.bigmodel.cn/api/paas/v4/videos/generations", { method: "POST", headers: { authorization: `Bearer ${BIG}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "cogvideox-flash", prompt }), signal: AbortSignal.timeout(30000) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.id) return { id: `big:${d.id}`, note: "ok" };
    return { note: `bigmodel:${r.status}:${String(d?.error?.message ?? "").slice(0, 100)}` };
  } catch { return { note: "bigmodel:err" }; }
}
async function poll(id: string, uid: string): Promise<{ status: string; url?: string; progress?: number; note?: string }> {
  const [prov, vid] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  try {
    if (prov === "rep" && REP) {
      const r = await fetch(`https://api.replicate.com/v1/predictions/${encodeURIComponent(vid)}`, { headers: { authorization: `Bearer ${REP}` }, signal: AbortSignal.timeout(20000) });
      const d = await r.json().catch(() => ({}));
      const st = String(d.status ?? "");
      const out = Array.isArray(d.output) ? d.output[0] : d.output;
      if (st === "succeeded" && typeof out === "string") { const u2 = await storeMp4(out, uid); return u2 ? { status: "completed", url: u2 } : { status: "failed", note: "store" }; }
      if (st === "failed" || st === "canceled") return { status: "failed" };
      return { status: "pending" };
    }
    if (prov === "nov" && NOV) {
      const r = await fetch(`https://aiapi-pro.com/v1/video/generations/${encodeURIComponent(vid)}`, { headers: { authorization: `Bearer ${NOV}` }, signal: AbortSignal.timeout(20000) });
      const d = await r.json().catch(() => ({}));
      const st = String(d.task_status ?? d.status ?? "").toUpperCase(); const src = d?.video_result?.[0]?.url as string | undefined;
      if ((st === "SUCCESS" || st === "SUCCEEDED" || st === "COMPLETED") && src) { const u2 = await storeMp4(src, uid); return u2 ? { status: "completed", url: u2 } : { status: "failed", note: "store" }; }
      if (st === "FAIL" || st === "FAILED") return { status: "failed" };
      return { status: "pending" };
    }
    if (prov === "done") return { status: "completed", url: vid };
    if (prov === "agnes" && AGNES) {
      const r = await fetch(`${AG_BASE}/agnesapi?video_id=${encodeURIComponent(vid)}&model_name=agnes-video-2.5-flash`, { headers: { authorization: `Bearer ${AGNES}` }, signal: AbortSignal.timeout(20000) });
      const d = await r.json().catch(() => ({}));
      if (r.status === 429) return { status: "pending", note: "rate" };
      const st = String(d.status ?? "").toLowerCase();
      if (["completed", "succeeded", "success", "done"].includes(st) && d.url) return { status: "completed", url: d.url };
      if (["failed", "error", "cancelled"].includes(st)) return { status: "failed", note: String(d?.error?.message ?? d?.error ?? "").slice(0, 100) };
      return { status: "pending", progress: Number(d.progress ?? 0) };
    }
    if (prov === "big" && BIG) {
      const r = await fetch(`https://open.bigmodel.cn/api/paas/v4/async-result/${encodeURIComponent(vid)}`, { headers: { authorization: `Bearer ${BIG}` }, signal: AbortSignal.timeout(20000) });
      const d = await r.json().catch(() => ({}));
      const st = String(d.task_status ?? "").toUpperCase();
      const url = d?.video_result?.[0]?.url;
      if (st === "SUCCESS" && url) return { status: "completed", url };
      if (st === "FAIL") return { status: "failed" };
      return { status: "pending" };
    }
  } catch { return { status: "pending", note: "err" }; }
  return { status: "failed", note: "unknown-provider" };
}



// ================= منطق المهام =================
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const adm = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const MAX_AGE_VIDEO_MS = 10 * 60 * 1000;
const STUCK_MS = 3 * 60 * 1000;
type Job = { id: string; user_id: string; chat_id: string; kind: "chat" | "image" | "video"; prompt: string | null; context: unknown; status: string; provider_ref: string | null; attempts: number; created_at: string; updated_at: string };
type OutMsg = { role: "assistant"; content: string; img?: string; video?: string };
const nowIso = () => new Date().toISOString();

async function fail(j: Job, why: string, userText = "ونس ما قدرش يكمّل طلبك. جرّب تاني."): Promise<string> {
  await adm.from("ai_jobs").update({ status: "failed", error: why.slice(0, 300), updated_at: nowIso() }).eq("id", j.id);
  await adm.from("notifications").insert({ recipient_id: j.user_id, actor_id: null, kind: "ai_done", title: "ونس", payload: { text: userText, chat_id: j.chat_id, failed: true } }).then(() => {}, () => {});
  return "failed";
}
async function finish(j: Job, msg: OutMsg): Promise<string> {
  // done أولًا وبشرط إنها لسه مش done: يمنع رسالة/إشعار مكرر لو اتنفذت مرتين
  const { data: upd } = await adm.from("ai_jobs").update({ status: "done", result: msg, error: null, updated_at: nowIso() }).eq("id", j.id).neq("status", "done").select("id");
  if (upd && upd.length) {
    const { data: chat } = await adm.from("ai_chats").select("messages").eq("id", j.chat_id).eq("user_id", j.user_id).maybeSingle();
    if (chat) {
      const cur = (Array.isArray(chat.messages) ? chat.messages : []) as unknown[];
      await adm.from("ai_chats").update({ messages: [...cur, msg].slice(-40), updated_at: nowIso() }).eq("id", j.chat_id).eq("user_id", j.user_id);
    }
    await adm.from("notifications").insert({ recipient_id: j.user_id, actor_id: null, kind: "ai_done", title: "ونس", payload: { text: "ونس خلّص ورد عليك", chat_id: j.chat_id } }).then(() => {}, () => {});
  }
  return "done";
}
function ctxMsgs(j: Job): Msg[] {
  const raw = (Array.isArray(j.context) ? j.context : []) as { role?: string; content?: string }[];
  let msgs: Msg[] = raw.slice(-12).filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content).slice(0, 4000) }));
  const p = (j.prompt ?? "").trim().slice(0, 4000);
  const last = msgs[msgs.length - 1];
  if (p && !(last && last.role === "user" && last.content === p)) msgs.push({ role: "user", content: p });
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  const merged: Msg[] = [];
  for (const m of msgs) { const l = merged[merged.length - 1]; if (l && l.role === m.role) l.content = `${l.content}\n${m.content}`.slice(0, 6000); else merged.push({ ...m }); }
  return merged;
}
async function capOk(uid: string, kind: "chat" | "video"): Promise<boolean> {
  if (kind === "chat") {
    const { data: n } = await adm.rpc("ai_usage_bump", { p_user: uid, p_kind: "chat" });
    return !(typeof n === "number" && n > Number(Deno.env.get("AI_CHAT_DAILY_CAP") ?? 40));
  }
  const { data: row } = await adm.from("ai_usage").select("count").eq("user_id", uid).eq("kind", "video").eq("day", nowIso().slice(0, 10)).maybeSingle();
  return !(row && Number(row.count) >= Number(Deno.env.get("AI_VIDEO_DAILY_CAP") ?? 5));
}
async function storeImage(uid: string, g: { mime: string; data: string }): Promise<string | null> {
  const ext = g.mime.includes("png") ? "png" : g.mime.includes("webp") ? "webp" : "jpg";
  const path = `${uid}/ai/${Date.now()}.${ext}`;
  const bin = Uint8Array.from(atob(g.data), (c) => c.charCodeAt(0));
  const up = await adm.storage.from("chat-media").upload(path, bin, { contentType: g.mime, upsert: false });
  if (up.error) { console.log("storeImage", up.error.message); return null; }
  return adm.storage.from("chat-media").getPublicUrl(path).data.publicUrl;
}
async function runChat(j: Job): Promise<string> {
  if (!(await capOk(j.user_id, "chat"))) return fail(j, "daily_cap", "وصلت للحد اليومي للمحادثة مع ونس، ارجع بكرة");
  const msgs = ctxMsgs(j);
  if (!msgs.length) return fail(j, "empty");
  let result: Result = { ok: false, error: FRIENDLY_FAIL, status: 502 };
  if (GEMINI_KEYS.length) result = await askGemini(msgs, []);
  if (result.ok) return finish(j, { role: "assistant", content: result.text });
  const fb = await askFallback(msgs, []);
  if (fb.ok) return finish(j, { role: "assistant", content: fb.text });
  const an = Deno.env.get("ANTHROPIC_API_KEY");
  if (an) { const r = await askAnthropic(an, msgs); if (r.ok) return finish(j, { role: "assistant", content: r.text }); }
  return fail(j, `chat:${lastTrace.join(",").slice(0, 200)}`);
}
async function runImage(j: Job): Promise<string> {
  if (!(await capOk(j.user_id, "chat"))) return fail(j, "daily_cap", "وصلت للحد اليومي مع ونس، ارجع بكرة");
  const msgs = ctxMsgs(j);
  const text = (j.prompt ?? "").trim() || msgs[msgs.length - 1]?.content || "";
  if (!text) return fail(j, "empty");
  const g = await genImage(await toEnglishPrompt(text));
  if (!g) return fail(j, `image:${dbg.join(",").slice(0, 200)}`, "مقدرتش أعمل الصورة دلوقتي، جرّب وصف تاني أو بعد شوية.");
  const url = await storeImage(j.user_id, g);
  if (!url) return fail(j, "image:store");
  return finish(j, { role: "assistant", content: "(صورة)", img: url });
}
async function runVideo(j: Job): Promise<string> {
  const age = Date.now() - new Date(j.created_at).getTime();
  if (!j.provider_ref) {
    if (age > MAX_AGE_VIDEO_MS) return fail(j, "video:timeout-start", "الفيديو أخد وقت طويل. جرّب تاني بعد شوية.");
    const rawPrompt = (j.prompt ?? "").trim().slice(0, 600);
    if (!rawPrompt) return fail(j, "empty");
    if (!(await capOk(j.user_id, "video"))) return fail(j, "daily_cap", "وصلت للحد اليومي لتوليد الفيديو. جرّب بكرة.");
    const prompt = await toVideoPrompt(rawPrompt);
    const notes: string[] = []; let id: string | undefined;
    const uid = j.user_id; const hf = Deno.env.get("HF_TOKEN");
    if (REP) { const r = await startRep(prompt); id = r.id; notes.push(r.note); }
    if (!id) { const a = await ltxTry(prompt, 3, null, uid); id = a.id; notes.push(a.note); if (!id && hf) { const b = await ltxTry(prompt, 3, hf, uid); id = b.id; notes.push(b.note); } }
    if (!id && NOV) { const r = await startNov(prompt); id = r.id; notes.push(r.note); }
    if (!id && AGNES) { const r = await startAgnes(prompt, "5"); id = r.id; notes.push(r.note); }
    if (!id && BIG) { const r = await startBig(prompt); id = r.id; notes.push(r.note); }
    if (!id) { const a = await animTry(prompt, null, uid); id = a.id; notes.push(a.note); }
    if (!id) {
      // مزوّد مجاني زحمة: نسيب المهمة queued ونعيد في الدقيقة الجاية، ونفشل بعد 10 دقايق
      await adm.from("ai_jobs").update({ status: "queued", error: notes.join(" | ").slice(0, 300), updated_at: nowIso() }).eq("id", j.id);
      return "retry";
    }
    await adm.rpc("ai_usage_bump", { p_user: uid, p_kind: "video" });
    await adm.from("ai_jobs").update({ status: "running", provider_ref: id, updated_at: nowIso() }).eq("id", j.id);
    j = { ...j, provider_ref: id };
  }
  if (age > MAX_AGE_VIDEO_MS && !j.provider_ref!.startsWith("done:")) return fail(j, "video:timeout", "الفيديو أخد وقت طويل. جرّب تاني بعد شوية.");
  const p = await poll(j.provider_ref!, j.user_id);
  if (p.status === "completed" && p.url) return finish(j, { role: "assistant", content: "(video)", video: p.url });
  if (p.status === "failed") return fail(j, `video:${p.note ?? "failed"}`, "مقدرتش أعمل الفيديو دلوقتي، جرّب وصف تاني.");
  await adm.from("ai_jobs").update({ updated_at: nowIso() }).eq("id", j.id);
  return "pending";
}
async function process(id: string): Promise<{ id: string; out: string }> {
  const { data: cur } = await adm.from("ai_jobs").select("*").eq("id", id).maybeSingle();
  if (!cur) return { id, out: "missing" };
  let j = cur as Job;
  if (j.status === "done" || j.status === "failed") return { id, out: j.status };
  if (j.status === "queued") {
    // claim ذري: queued -> running
    const { data: c } = await adm.from("ai_jobs").update({ status: "running", attempts: j.attempts + 1, updated_at: nowIso() }).eq("id", id).eq("status", "queued").select("*");
    if (!c || !c.length) return { id, out: "claimed-elsewhere" };
    j = c[0] as Job;
  } else if (j.kind !== "video") {
    // running لصورة/شات: لو لسه شغال (أقل من 3 دقايق) نسيبه، لو واقف نعيده أو نفشله
    if (Date.now() - new Date(j.updated_at).getTime() < STUCK_MS) return { id, out: "in-progress" };
    if (j.attempts >= 3) return { id, out: await fail(j, "stuck") };
    const { data: c } = await adm.from("ai_jobs").update({ attempts: j.attempts + 1, updated_at: nowIso() }).eq("id", id).eq("status", "running").eq("updated_at", j.updated_at).select("*");
    if (!c || !c.length) return { id, out: "claimed-elsewhere" };
    j = c[0] as Job;
  } else {
    // فيديو running: نتأكد إن مفيش tick تاني بيعمل poll في نفس اللحظة (آخر 20 ثانية)
    if (Date.now() - new Date(j.updated_at).getTime() < 20000) return { id, out: "recent" };
  }
  try {
    const out = j.kind === "chat" ? await runChat(j) : j.kind === "image" ? await runImage(j) : await runVideo(j);
    return { id, out };
  } catch (e) {
    console.log("job error", id, String(e));
    if (j.kind === "video") return { id, out: "error-retry" };
    await adm.from("ai_jobs").update({ status: j.attempts >= 3 ? "failed" : "queued", error: String(e).slice(0, 300), updated_at: nowIso() }).eq("id", id);
    return { id, out: "error" };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  // [sec] auth: (a) cron sends x-push-secret (validated in the DB vault), or (b) a signed-in user who owns the job_id.
  const body = await req.json().catch(() => ({}));
  const jobId = typeof body?.job_id === "string" && /^[0-9a-f-]{36}$/i.test(body.job_id) ? body.job_id : null;
  const supplied = req.headers.get("x-push-secret");
  let trusted = false;
  if (supplied) {
    const { data: okSecret } = await adm.rpc("validate_push_drain_secret", { p_secret: supplied });
    trusted = okSecret === true;
  }
  if (!trusted) {
    const tok = (req.headers.get("Authorization") ?? "").replace(/^Bearer /i, "");
    const asUser = createClient(SB_URL, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: `Bearer ${tok}` } } });
    const { data: au } = tok ? await asUser.auth.getUser(tok) : { data: { user: null } };
    const uid = au?.user?.id;
    if (!uid || !jobId) return J({ error: "unauthorized" }, 401);
    const { data: own } = await adm.from("ai_jobs").select("id").eq("id", jobId).eq("user_id", uid).maybeSingle();
    if (!own) return J({ error: "unauthorized" }, 403);
    const { data: okRate } = await adm.rpc("sec_rate_hit", { p_key: `aijob:${uid}`, p_max: 60, p_window_seconds: 60 });
    if (okRate === false) return J({ error: "rate_limited" }, 429);
  }
  let ids: string[];
  if (jobId) ids = [jobId];
  else {
    const { data } = await adm.from("ai_jobs").select("id").in("status", ["queued", "running"]).order("created_at", { ascending: true }).limit(5);
    ids = (data ?? []).map((r: { id: string }) => r.id);
  }
  const results = await Promise.all(ids.map((id) => process(id)));
  return J({ processed: results });
});
