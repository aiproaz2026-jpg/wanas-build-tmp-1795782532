import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { guardTranscript, tooSmallToHoldSpeech, type Seg } from "./guard.ts";

// بوابة الذكاء الاصطناعي المجانية لونس: ٣ مجموعات (كلام/صورة/فيديو) وكل مجموعة فيها موديلات كتير مجانية.
// أي موديل بيفشل (429/503/5xx/تايم أوت/رد فاضي) بيتحط في "راحة" ونكمل على اللي بعده تلقائيًا.
// المفاتيح من secrets بس (GROQ_API_KEY, MISTRAL_API_KEY, NVIDIA_API_KEY, OPENROUTER_API_KEY, HF_TOKEN, CF_*, GEMINI_*).
// موديل من غير مفتاحه بيتخطّى بهدوء. الكتالوج هنا هو "المرشّحين"؛ العدد الحقيقي بيطلع من الـprobe (scripts/ai_pool_probe.py).
//
// POST {pool:"speech", audio_b64, mime, lang?}                 -> {ok, text, segments?, none?, model}
// POST {pool:"image",  image_b64[], mime?, prompt}            -> {ok, text, model}
// POST {pool:"video",  video_b64, mime, prompt} أو {frames_b64:[...], prompt} -> {ok, text, model}
// POST {probe:true, pool, ids?, samples:{...}}  (service role بس)  -> نتيجة كل موديل
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const env = (k: string) => Deno.env.get(k) || undefined;

type Pool = "speech" | "image" | "video";
type Adapter = "stt-oai" | "stt-cf" | "stt-hf" | "stt-gem" | "stt-chat" | "v-oai" | "v-cf-img" | "v-gem";
type Entry = {
  id: string; pool: Pool; ad: Adapter; model: string; tier: 1 | 2 | 3;
  base?: string; key?: string; multi?: boolean; native?: boolean; vj?: boolean; legacy?: boolean;
};
const BASES: Record<string, { base: () => string | undefined; key?: string }> = {
  groq: { base: () => "https://api.groq.com/openai/v1", key: "GROQ_API_KEY" },
  mistral: { base: () => "https://api.mistral.ai/v1", key: "MISTRAL_API_KEY" },
  nvidia: { base: () => "https://integrate.api.nvidia.com/v1", key: "NVIDIA_API_KEY" },
  or: { base: () => "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY" },
  hf: { base: () => "https://router.huggingface.co/v1", key: "HF_TOKEN" },
  cf: { base: () => (env("CF_ACCOUNT_ID") ? `https://api.cloudflare.com/client/v4/accounts/${env("CF_ACCOUNT_ID")}/ai/v1` : undefined), key: "CF_API_TOKEN" },
  poll: { base: () => "https://text.pollinations.ai/openai" },
  github: { base: () => "https://models.github.ai/inference", key: "GITHUB_TOKEN" },
  novai: { base: () => "https://aiapi-pro.com/v1", key: "NOVAI_API_KEY" },
  zai: { base: () => "https://api.z.ai/api/paas/v4", key: "ZAI_API_KEY" },
};
const PRIVATE_BLOCK = new Set(["or", "hf", "poll", "github", "novai", "zai"]); // مزوّدين مجانيين مش بنبعتلهم مرفقات خاصة
const GEM_KEYS = (): string[] => [env("GEMINI_API_KEY_PRIMARY"), env("GEMINI_API_KEY")].filter((k, i, a): k is string => !!k && a.indexOf(k) === i);

const E = (id: string, pool: Pool, ad: Adapter, model: string, tier: 1 | 2 | 3, x: Partial<Entry> = {}): Entry => ({ id, pool, ad, model, tier, ...x });
const stt = (p: string, m: string, tier: 1 | 2 | 3, x: Partial<Entry> = {}) => E(`${p}:${m}`, "speech", "stt-oai", m, tier, { base: p, ...x });
const vis = (p: string, m: string, tier: 1 | 2 | 3, x: Partial<Entry> = {}) => E(`${p}:${m}`, "image", "v-oai", m, tier, { base: p, multi: true, ...x });
const GEM_M = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-flash-latest", "gemini-flash-lite-latest", "gemini-3.1-flash-lite"];

const CATALOG: Entry[] = [
  // ---- كلام (تفريغ) ----
  stt("groq", "whisper-large-v3-turbo", 1, { vj: true }), stt("groq", "whisper-large-v3", 1, { vj: true }),
  E("cf:whisper-large-v3-turbo", "speech", "stt-cf", "@cf/openai/whisper-large-v3-turbo", 1),
  E("cf:whisper", "speech", "stt-cf", "@cf/openai/whisper", 2, { legacy: true }),
  stt("mistral", "voxtral-mini-latest", 1), stt("mistral", "voxtral-mini-2507", 2),
  ...["openai/whisper-large-v3", "openai/whisper-large-v3-turbo", "openai/whisper-large-v2", "openai/whisper-medium", "openai/whisper-small", "openai/whisper-base", "openai/whisper-tiny", "distil-whisper/distil-large-v3"]
    .map((m, i) => E(`hf:${m}`, "speech", "stt-hf", m, i < 2 ? 2 : 3)),
  E("or:nemotron-omni", "speech", "stt-chat", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", 3, { base: "or" }),
  ...GEM_M.map((m) => E(`gem:${m}`, "speech", "stt-gem", m, 3)),
  // ---- صورة (فهم/وصف) ----
  vis("or", "nvidia/nemotron-3.5-super-vl:free", 1), vis("or", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", 2),
  vis("or", "google/gemma-4-26b-a4b-it:free", 1), vis("or", "google/gemma-4-31b-it:free", 1), vis("or", "openrouter/free", 3),
  vis("cf", "@cf/meta/llama-3.2-11b-vision-instruct", 2), vis("cf", "@cf/mistralai/mistral-small-3.1-24b-instruct", 2),
  vis("cf", "@cf/meta/llama-4-scout-17b-16e-instruct", 2), vis("cf", "@cf/google/gemma-3-12b-it", 2),
  E("cf:llava", "image", "v-cf-img", "@cf/llava-hf/llava-1.5-7b-hf", 3), E("cf:uform", "image", "v-cf-img", "@cf/unum/uform-gen2-qwen-500m", 3),
  vis("groq", "meta-llama/llama-4-scout-17b-16e-instruct", 1), vis("groq", "meta-llama/llama-4-maverick-17b-128e-instruct", 1),
  vis("mistral", "pixtral-12b-2409", 2), vis("mistral", "mistral-small-latest", 2), vis("mistral", "pixtral-large-latest", 2),
  vis("nvidia", "meta/llama-3.2-90b-vision-instruct", 2), vis("nvidia", "meta/llama-3.2-11b-vision-instruct", 2),
  vis("nvidia", "microsoft/phi-3.5-vision-instruct", 3, { multi: false }), vis("nvidia", "nvidia/llama-3.1-nemotron-nano-vl-8b-v1", 3),
  vis("hf", "Qwen/Qwen2.5-VL-7B-Instruct", 2), vis("hf", "Qwen/Qwen2.5-VL-72B-Instruct", 2), vis("hf", "google/gemma-3-27b-it", 3), vis("hf", "meta-llama/Llama-3.2-11B-Vision-Instruct", 3),
  vis("poll", "openai", 3, { multi: false }), vis("poll", "openai-fast", 3, { multi: false }),
  vis("github", "openai/gpt-4o-mini", 2), vis("github", "openai/gpt-4.1-mini", 2), vis("github", "meta/llama-3.2-11b-vision-instruct", 3),
  vis("novai", "glm-4.6v-flash", 1), vis("novai", "glm-4.6v", 2), vis("novai", "qwen3-vl-plus", 2),
  vis("zai", "glm-4.6v-flash", 2), vis("zai", "glm-4.5v", 3),
  ...GEM_M.map((m) => E(`gem:${m}`, "image", "v-gem", m, 3, { multi: true })),
  // ---- فيديو: موديلات بتاخد فيديو مباشرة ----
  ...["nvidia/nemotron-3.5-super-vl:free", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", "google/gemma-4-26b-a4b-it:free", "google/gemma-4-31b-it:free"]
    .map((m, i) => E(`or:${m}`, "video", "v-oai", m, i % 3 === 1 ? 2 : 1, { base: "or", native: true })),
  ...GEM_M.map((m) => E(`gem:${m}`, "video", "v-gem", m, 3, { native: true })),
];
// فيديو بدون دعم مباشر: بناخد كام فريم (من العميل) وندّيهم لأي موديل صور بيقبل أكتر من صورة.
const framesEntries = (): Entry[] => CATALOG.filter((e) => e.pool === "image" && e.multi).map((e) => ({ ...e, pool: "video" as Pool, id: "frames:" + e.id }));
const entriesFor = (pool: Pool, mode: "native" | "frames" | "all" = "all"): Entry[] => {
  if (pool !== "video") return CATALOG.filter((e) => e.pool === pool);
  const nat = CATALOG.filter((e) => e.pool === "video");
  return mode === "native" ? nat : mode === "frames" ? framesEntries() : [...nat, ...framesEntries()];
};

// ---------- عداد يومي دائم لكل مزوّد (كوتا مجانية) ----------
// سقف يومي تقريبي لكل مزوّد مجاني (محافظ). لما العداد يوصل للسقف بنتخطّى المزوّد لبكرة.
const DAILY_CAP: Record<string, number> = { groq: 1900, or: 45, gem: 230, cf: 9000, hf: 200, mistral: 400, nvidia: 900, poll: 800, github: 45, novai: 900, zai: 900 };
const capOf = (id: string) => DAILY_CAP[id.split(":")[0]] ?? 500;
async function provUsedToday(sb: ReturnType<typeof createClient>, ids: string[]): Promise<Record<string, number>> {
  const provs = [...new Set(ids.map((i) => i.split(":")[0]))];
  const out: Record<string, number> = {};
  if (!provs.length) return out;
  const { data } = await sb.from("ai_provider_usage").select("provider, requests").eq("day", (new Date()).toISOString().slice(0, 10)).in("provider", provs);
  for (const r of data ?? []) out[(r as { provider: string }).provider] = (r as { requests: number }).requests;
  return out;
}
async function provBump(sb: ReturnType<typeof createClient>, id: string, okk: boolean) {
  try { await sb.rpc("ai_provider_bump", { p_provider: id.split(":")[0], p_ok: okk }); } catch { /* العداد مش بيوقف الخدمة */ }
}

// ---------- راحة الموديلات الفاشلة (لكل instance؛ كفاية لتخفيف الضغط) ----------
const cool = new Map<string, number>();
const isCool = (id: string) => (cool.get(id) ?? 0) > Date.now();
function coolFor(id: string, status: number, retryAfterSec?: number) {
  const s = status === 429 ? Math.min(Math.max(retryAfterSec ?? 60, 20), 600)
    : status === 401 || status === 403 || status === 404 ? 1800
    : status === 408 || status === 0 ? 30 : 60;
  cool.set(id, Date.now() + s * 1000);
}
class HttpErr extends Error { constructor(public status: number, msg: string, public retry?: number) { super(msg); } }

const b64dec = (s: string) => { try { return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); } catch { return new Uint8Array(); } };
function b64enc(u: Uint8Array) { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
const T = (ms: number) => AbortSignal.timeout(ms);
async function ok(r: Response): Promise<Response> {
  if (r.ok) return r;
  const body = (await r.text().catch(() => "")).slice(0, 120).replace(/\s+/g, " ");
  throw new HttpErr(r.status, `${r.status} ${body}`, Number(r.headers.get("retry-after")) || undefined);
}
const keyOf = (e: Entry): string | undefined => { const b = e.base ? BASES[e.base] : undefined; return b?.key ? env(b.key) : undefined; };
/** هل الموديل ده متاح (مفتاحه موجود)؟ */
export function configured(e: Entry): boolean {
  if (e.ad === "stt-gem" || e.ad === "v-gem") return GEM_KEYS().length > 0;
  if (e.ad === "stt-cf" || e.ad === "v-cf-img") return !!env("CF_ACCOUNT_ID") && !!env("CF_API_TOKEN");
  if (e.ad === "stt-hf") return !!env("HF_TOKEN");
  const b = e.base ? BASES[e.base] : undefined;
  if (!b || !b.base()) return false;
  return b.key ? !!env(b.key) : true;
}

type In = { audio?: Uint8Array; mime?: string; lang?: string; images?: string[]; video?: string; prompt?: string };
type Out = { text: string; segments?: Seg[]; duration?: number };
const extOf = (mime = "") => (/mpeg|mp3/.test(mime) ? "mp3" : /wav/.test(mime) ? "wav" : /ogg/.test(mime) ? "ogg" : /webm/.test(mime) ? "webm" : /flac/.test(mime) ? "flac" : /3gpp/.test(mime) ? "3gp" : /video/.test(mime) ? "mp4" : "m4a");
const STT_PROMPT = "Transcribe this audio exactly as spoken, in the language spoken (Egyptian Arabic stays Egyptian Arabic, written in Arabic script). Return ONLY the transcript. If there is no speech, return an empty string.";

async function callEntry(e: Entry, i: In, ms = 40000): Promise<Out> {
  const mime = i.mime || "audio/mp4";
  switch (e.ad) {
    case "stt-oai": {
      const b = BASES[e.base!]; const fd = new FormData();
      fd.append("file", new Blob([i.audio! as BlobPart], { type: mime }), `a.${extOf(mime)}`); fd.append("model", e.model);
      if (i.lang) fd.append("language", i.lang);
      fd.append("temperature", "0"); if (e.vj) fd.append("response_format", "verbose_json");
      const r = await ok(await fetch(`${b.base()}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${keyOf(e)}` }, body: fd, signal: T(ms) }));
      const d = await r.json();
      const segs: Seg[] = (d.segments ?? []).map((s: Record<string, number | string>) => ({ s: +s.start, e: +s.end, t: String(s.text ?? ""), nsp: s.no_speech_prob as number | undefined, lp: s.avg_logprob as number | undefined, cr: s.compression_ratio as number | undefined }));
      return { text: String(d.text ?? ""), segments: segs.length ? segs : undefined, duration: d.duration };
    }
    case "stt-cf": {
      const body = e.legacy ? { audio: Array.from(i.audio!) } : { audio: b64enc(i.audio!), ...(i.lang ? { language: i.lang } : {}) };
      const r = await ok(await fetch(`https://api.cloudflare.com/client/v4/accounts/${env("CF_ACCOUNT_ID")}/ai/run/${e.model}`, { method: "POST", headers: { authorization: `Bearer ${env("CF_API_TOKEN")}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: T(ms) }));
      const d = await r.json(); if (d.success === false) throw new HttpErr(502, JSON.stringify(d.errors).slice(0, 100));
      const res = d.result ?? {};
      const segs: Seg[] = (res.segments ?? []).map((s: Record<string, number | string>) => ({ s: +s.start, e: +s.end, t: String(s.text ?? ""), nsp: s.no_speech_prob as number | undefined, lp: s.avg_logprob as number | undefined, cr: s.compression_ratio as number | undefined }));
      return { text: String(res.text ?? ""), segments: segs.length ? segs : undefined };
    }
    case "stt-hf": {
      const r = await ok(await fetch(`https://router.huggingface.co/hf-inference/models/${e.model}`, { method: "POST", headers: { authorization: `Bearer ${env("HF_TOKEN")}`, "content-type": mime }, body: i.audio! as BodyInit, signal: T(ms) }));
      const d = await r.json(); return { text: String(d.text ?? "") };
    }
    case "stt-gem": return { text: await gem(e.model, [{ text: STT_PROMPT }, { inline_data: { mime_type: mime, data: b64enc(i.audio!) } }], ms) };
    case "stt-chat": {
      const b = BASES[e.base!];
      const r = await ok(await fetch(`${b.base()}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${keyOf(e)}`, "content-type": "application/json" }, body: JSON.stringify({ model: e.model, max_tokens: 1500, temperature: 0, messages: [{ role: "user", content: [{ type: "text", text: STT_PROMPT }, { type: "input_audio", input_audio: { data: b64enc(i.audio!), format: extOf(mime) } }] }] }), signal: T(ms) }));
      return { text: chatText(await r.json()) };
    }
    case "v-oai": {
      const b = BASES[e.base!]; const content: Record<string, unknown>[] = [{ type: "text", text: i.prompt ?? "Describe this." }];
      for (const im of i.images ?? []) content.push({ type: "image_url", image_url: { url: im.startsWith("data:") ? im : `data:${mime.startsWith("image/") ? mime : "image/jpeg"};base64,${im}` } });
      if (i.video) content.push({ type: "video_url", video_url: { url: `data:${mime.startsWith("video/") ? mime : "video/mp4"};base64,${i.video}` } });
      const r = await ok(await fetch(`${b.base()}/chat/completions`, { method: "POST", headers: { ...(keyOf(e) ? { authorization: `Bearer ${keyOf(e)}` } : {}), "content-type": "application/json" }, body: JSON.stringify({ model: e.model, max_tokens: 1200, temperature: 0.2, messages: [{ role: "user", content }] }), signal: T(ms) }));
      return { text: chatText(await r.json()) };
    }
    case "v-cf-img": {
      const raw = (i.images?.[0] ?? "").replace(/^data:[^,]+,/, ""); if (!raw || raw.length > 2_000_000) throw new HttpErr(413, "image too big for this model");
      const r = await ok(await fetch(`https://api.cloudflare.com/client/v4/accounts/${env("CF_ACCOUNT_ID")}/ai/run/${e.model}`, { method: "POST", headers: { authorization: `Bearer ${env("CF_API_TOKEN")}`, "content-type": "application/json" }, body: JSON.stringify({ image: Array.from(b64dec(raw)), prompt: i.prompt ?? "Describe this image.", max_tokens: 400 }), signal: T(ms) }));
      const d = await r.json(); if (d.success === false) throw new HttpErr(502, JSON.stringify(d.errors).slice(0, 100));
      return { text: String(d.result?.description ?? d.result?.response ?? "") };
    }
    case "v-gem": {
      const parts: Record<string, unknown>[] = [{ text: i.prompt ?? "Describe this." }];
      for (const im of i.images ?? []) { const m = /^data:([^;]+);base64,(.*)$/s.exec(im); parts.push({ inline_data: { mime_type: m ? m[1] : "image/jpeg", data: m ? m[2] : im } }); }
      if (i.video) parts.push({ inline_data: { mime_type: mime.startsWith("video/") ? mime : "video/mp4", data: i.video } });
      return { text: await gem(e.model, parts, ms) };
    }
  }
}
function chatText(d: Record<string, unknown>): string {
  const c = (d.choices as { message?: { content?: unknown } }[] | undefined)?.[0]?.message?.content;
  return typeof c === "string" ? c : Array.isArray(c) ? c.map((p: { text?: string }) => p.text ?? "").join("") : "";
}
async function gem(model: string, parts: Record<string, unknown>[], ms: number): Promise<string> {
  let last: HttpErr | null = null;
  for (const key of GEM_KEYS()) {
    try {
      const r = await ok(await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST", headers: { "x-goog-api-key": key, "content-type": "application/json" }, body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0, maxOutputTokens: 4000, thinkingConfig: { thinkingBudget: 0 } } }), signal: T(ms) }));
      const d = await r.json();
      return (d?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
    } catch (e) { last = e instanceof HttpErr ? e : new HttpErr(0, String(e)); if (last.status !== 429 && last.status !== 401 && last.status !== 403 && last.status < 500 && last.status !== 0) throw last; }
  }
  throw last ?? new HttpErr(0, "no gemini key");
}

// ---------- التدوير ----------
function order(list: Entry[]): Entry[] {
  // الأفضل أولًا، ونخلط جوه نفس الدرجة عشان الحمل يتوزّع على المزوّدين
  const out: Entry[] = [];
  for (const t of [1, 2, 3] as const) { const g = list.filter((e) => e.tier === t); for (let i = g.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [g[i], g[j]] = [g[j], g[i]]; } out.push(...g); }
  return out;
}
type Tried = { id: string; r: string };
async function rotate(sb: ReturnType<typeof createClient>, list: Entry[], inp: In, accept: (o: Out) => boolean, opts: { maxTries?: number; budgetMs?: number; perMs?: number } = {}): Promise<{ ok: true; out: Out; model: string; tried: Tried[] } | { ok: false; tried: Tried[] }> {
  const tried: Tried[] = []; const t0 = Date.now(); let n = 0;
  const cand = list.filter((x) => configured(x) && !isCool(x.id));
  const used = await provUsedToday(sb, cand.map((c) => c.id)).catch(() => ({} as Record<string, number>));
  for (const e of order(cand)) {
    if (n >= (opts.maxTries ?? 7) || Date.now() - t0 > (opts.budgetMs ?? 100000)) break;
    if ((used[e.id.split(":")[0]] ?? 0) >= capOf(e.id)) { tried.push({ id: e.id, r: "capped" }); continue; }
    n++;
    try {
      const out = await callEntry(e, inp, opts.perMs ?? 40000);
      if (!accept(out)) { coolFor(e.id, 500); provBump(sb, e.id, false); tried.push({ id: e.id, r: "empty" }); continue; }
      provBump(sb, e.id, true);
      return { ok: true, out, model: e.id, tried };
    } catch (er) {
      const he = er instanceof HttpErr ? er : new HttpErr(0, String(er).slice(0, 80));
      coolFor(e.id, he.status, he.retry); provBump(sb, e.id, false); tried.push({ id: e.id, r: String(he.status || "err") });
    }
  }
  return { ok: false, tried };
}

// ---------- الدخول ----------
async function who(req: Request): Promise<"service" | "user" | null> {
  const auth = req.headers.get("Authorization") ?? "";
  const svc = env("SUPABASE_SERVICE_ROLE_KEY");
  if (svc && auth === `Bearer ${svc}`) return "service";
  const sb = createClient(env("SUPABASE_URL")!, env("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data } = await sb.auth.getUser();
  if (data?.user) return "user";
  // مفتاح الخدمة قد يكون بصيغة تانية من اللي في الـenv: نتأكد منه فعليًا عند Auth (الأدمن بس بيعدّي).
  if (auth.startsWith("Bearer ey") || auth.startsWith("Bearer sb_secret_")) {
    const r = await fetch(`${env("SUPABASE_URL")}/auth/v1/admin/users?per_page=1`, { headers: { Authorization: auth, apikey: auth.slice(7) }, signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (r?.ok) return "service";
  }
  return null;
}
const budgetOf = (b: { budget_ms?: number }) => Math.min(Math.max(Number(b.budget_ms) || 100000, 8000), 100000);
const FRIENDLY = "الذكاء الاصطناعي مشغول دلوقتي، جرّب كمان شوية.";
const MAX_B64 = 28_000_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const role = await who(req);
  if (!role) return J({ ok: false, error: "سجّل دخولك الأول" }, 401);
  const b = await req.json().catch(() => ({}));
  const pool = b.pool as Pool;
  if (pool !== "speech" && pool !== "image" && pool !== "video") return J({ ok: false, error: "طلب غير صحيح" }, 400);

  // ---- probe / list (service فقط) ----
  if (b.probe || b.list) {
    if (role !== "service") return J({ ok: false, error: "مش مسموح" }, 403);
    const all = entriesFor(pool, b.mode ?? "all");
    if (b.list) return J({ ok: true, pool, entries: all.map((e) => ({ id: e.id, tier: e.tier, configured: configured(e) })) });
    const s = b.samples ?? {};
    const ids: string[] | undefined = Array.isArray(b.ids) ? b.ids : undefined;
    const sel = ids ? all.filter((e) => ids.includes(e.id)) : all;
    const inp: In = pool === "speech"
      ? { audio: s.audio_b64 ? b64dec(s.audio_b64) : undefined, mime: s.audio_mime ?? "audio/mp4", lang: b.lang }
      : pool === "image" ? { images: s.image_b64 ? [s.image_b64] : [], mime: s.image_mime ?? "image/png", prompt: s.prompt }
      : { video: s.video_b64, mime: s.video_mime ?? "video/mp4", images: s.frames_b64 ?? [], prompt: s.prompt };
    const res = [];
    for (const e of sel) {
      if (!configured(e)) { res.push({ id: e.id, status: "nokey" }); continue; }
      const t0 = Date.now();
      try {
        const frames = e.id.startsWith("frames:");
        const ee = frames ? { ...e, pool: "image" as Pool } : e;
        const o = await callEntry(ee, frames ? { ...inp, video: undefined } : (e.native ? { ...inp, images: [] } : inp), 55000);
        res.push({ id: e.id, status: o.text.trim() || o.segments?.length ? "ok" : "empty", ms: Date.now() - t0, text: o.text.slice(0, 300), segs: o.segments?.length });
      } catch (er) { const he = er instanceof HttpErr ? er : new HttpErr(0, String(er)); res.push({ id: e.id, status: "fail", ms: Date.now() - t0, code: he.status, note: he.message.slice(0, 140) }); }
    }
    return J({ ok: true, pool, results: res });
  }

  const sbAdmin = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY") ?? env("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
  if (pool === "speech") {
    if (typeof b.audio_b64 !== "string" || b.audio_b64.length > MAX_B64) return J({ ok: false, error: "الملف الصوتي مش صالح أو كبير" }, 400);
    const audio = b64dec(b.audio_b64);
    if (tooSmallToHoldSpeech(audio.length, b.mime)) return J({ ok: true, text: "", none: true, reason: "tiny", model: null });
    if (audio.length > 24 * 1024 * 1024) return J({ ok: false, error: "الملف كبير على التفريغ" }, 413);
    const r = await rotate(sbAdmin, entriesFor("speech"), { audio, mime: b.mime, lang: b.lang }, () => true, { maxTries: 8, budgetMs: budgetOf(b) });
    if (!r.ok) return J({ ok: false, error: FRIENDLY, tried: r.tried }, r.tried.length ? 502 : 503);
    // أي موديل رجّع نص فاضي = "مفيش كلام" مش خطأ
    const g = guardTranscript(r.out.text, r.out.segments ?? [], { durationSec: r.out.duration ?? b.duration });
    return J({ ok: true, text: g.text, segments: g.segments.length ? g.segments.map((s) => ({ s: s.s, e: s.e, t: s.t })) : undefined, none: g.none, reason: g.reason, model: r.model, tried: r.tried });
  }
  if (pool === "image") {
    const images: string[] = Array.isArray(b.image_b64) ? b.image_b64 : typeof b.image_b64 === "string" ? [b.image_b64] : [];
    if (!images.length || images.join("").length > MAX_B64) return J({ ok: false, error: "الصورة مش صالحة أو كبيرة" }, 400);
    const multi = images.length > 1;
    // [privacy] مرفقات خاصة (شات/DM): مش بنبعتها لبولّينات أو مجمّعات مجانية تالتة
    const priv = b.private === true;
    const r = await rotate(sbAdmin, entriesFor("image").filter((e) => !multi || e.multi).filter((e) => !(priv && PRIVATE_BLOCK.has(e.id.split(":")[0]))), { images, mime: b.mime, prompt: String(b.prompt ?? "اوصف الصورة دي بإيجاز.").slice(0, 2000) }, (o) => !!o.text.trim(), { budgetMs: budgetOf(b) });
    return r.ok ? J({ ok: true, text: r.out.text.trim(), model: r.model, tried: r.tried }) : J({ ok: false, error: FRIENDLY, tried: r.tried }, r.tried.length ? 502 : 503);
  }
  // video
  const prompt = String(b.prompt ?? "لخّص الفيديو ده بإيجاز.").slice(0, 2000);
  const frames: string[] = Array.isArray(b.frames_b64) ? b.frames_b64.slice(0, 12) : [];
  if (typeof b.video_b64 === "string" && b.video_b64.length <= MAX_B64) {
    const r = await rotate(sbAdmin, entriesFor("video", "native"), { video: b.video_b64, mime: b.mime, prompt }, (o) => !!o.text.trim(), { perMs: 55000, budgetMs: budgetOf(b) });
    if (r.ok) return J({ ok: true, text: r.out.text.trim(), model: r.model, via: "video", tried: r.tried });
    if (!frames.length) return J({ ok: false, error: FRIENDLY, tried: r.tried }, r.tried.length ? 502 : 503);
  }
  if (frames.length) {
    const r = await rotate(sbAdmin, entriesFor("video", "frames").map((e) => ({ ...e, pool: "image" as Pool })), { images: frames, mime: "image/jpeg", prompt }, (o) => !!o.text.trim(), { budgetMs: budgetOf(b) });
    return r.ok ? J({ ok: true, text: r.out.text.trim(), model: r.model, via: "frames", tried: r.tried }) : J({ ok: false, error: FRIENDLY, tried: r.tried }, 502);
  }
  return J({ ok: false, error: "ابعت الفيديو أو كام فريم منه" }, 400);
});
