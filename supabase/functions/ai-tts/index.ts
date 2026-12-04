import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// نص -> صوت (مساعد الرد الصوتي) بمزوّدين مجانيين وfailover تلقائي. عربي أولًا.
// POST (بتوكن المستخدم) {text, lang?:"ar", voice?:"f"|"m"}
//   -> {ok:true, audio_b64, mime, provider, model} أو {ok:false, fallback:"device"} (الكلاينت يقرا بصوت الجهاز: مفيش انقطاع)
// الترتيب: Gemini TTS (مصري/عربي) -> Groq Orpheus Arabic -> VoiceRSS (لو VOICERSS_KEY متحط).
// خصوصية: Gemini المجاني بيتدرّب على المحتوى، فالنص هنا نص مساعد/ردود عامة مش رسائل خاصة بين مستخدمين.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const env = (k: string) => Deno.env.get(k);
export const MAX_CHARS = 700;

export function pcmToWav(pcm: Uint8Array, rate = 24000, ch = 1): Uint8Array {
  const h = new DataView(new ArrayBuffer(44)); const w = (o: number, s: string) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); h.setUint32(4, 36 + pcm.length, true); w(8, "WAVE"); w(12, "fmt "); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, ch, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * ch * 2, true); h.setUint16(32, ch * 2, true); h.setUint16(34, 16, true); w(36, "data"); h.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length); out.set(new Uint8Array(h.buffer), 0); out.set(pcm, 44); return out;
}
const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

type Out = { audio_b64: string; mime: string; model: string };
type Prov = { id: string; on: () => boolean; run: (text: string, voice: string) => Promise<Out> };
class Http extends Error { constructor(public status: number, m: string) { super(m); } }

// مزوّد اتعطّل (429/5xx/مفتاح) بيرتاح دقايق في نفس الـisolate عشان مانضيّعش وقت عليه
const cool = new Map<string, number>();
export const resetCool = () => cool.clear();
const isCool = (id: string) => (cool.get(id) ?? 0) > Date.now();

let gemModels: { at: number; list: string[] } | null = null;
async function gemTtsModels(key: string): Promise<string[]> {
  if (gemModels && Date.now() - gemModels.at < 6 * 3600_000) return gemModels.list;
  let list: string[] = [];
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key } });
    const d = await r.json();
    list = ((d.models ?? []) as { name: string; supportedGenerationMethods?: string[] }[]).map((m) => m.name.replace(/^models\//, "")).filter((n) => /tts/i.test(n)).sort((a, b) => (/flash/.test(b) ? 1 : 0) - (/flash/.test(a) ? 1 : 0));
  } catch { /* ثابت تحت */ }
  if (!list.length) list = ["gemini-2.5-flash-preview-tts"];
  gemModels = { at: Date.now(), list }; return list;
}
const GEM_VOICE: Record<string, string> = { f: "Kore", m: "Puck" };
async function gemTts(text: string, voice: string): Promise<Out> {
  const keys = [env("GEMINI_API_KEY_PRIMARY"), env("GEMINI_API_KEY")].filter(Boolean) as string[];
  if (!keys.length) throw new Http(0, "no key");
  let last: Http = new Http(0, "none");
  for (const key of keys) for (const model of (await gemTtsModels(key)).slice(0, 2)) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: `اقرأ بصوت طبيعي وبلهجة مصرية واضحة: ${text}` }] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: GEM_VOICE[voice] ?? "Kore" } } } } }),
      });
      if (!r.ok) { last = new Http(r.status, (await r.text()).slice(0, 120)); continue; }
      const d = await r.json();
      const part = (d?.candidates?.[0]?.content?.parts ?? []).find((p: { inlineData?: { data?: string } }) => p.inlineData?.data);
      if (!part) { last = new Http(502, "empty"); continue; }
      const mime: string = part.inlineData.mimeType ?? "audio/L16;rate=24000";
      const rate = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000);
      return { audio_b64: b64(pcmToWav(unb64(part.inlineData.data), rate)), mime: "audio/wav", model: `gem:${model}` };
    } catch (e) { last = new Http(0, String(e)); }
  }
  throw last;
}
const GROQ_VOICE: Record<string, string> = { f: "lulwa", m: "abdullah" };
async function groqTts(text: string, voice: string): Promise<Out> {
  const key = env("GROQ_API_KEY"); if (!key) throw new Http(0, "no key");
  const model = "canopylabs/orpheus-arabic-saudi";
  const r = await fetch("https://api.groq.com/openai/v1/audio/speech", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ model, input: text, voice: GROQ_VOICE[voice] ?? "lulwa", response_format: "wav" }) });
  if (!r.ok) throw new Http(r.status, (await r.text()).slice(0, 160));
  return { audio_b64: b64(new Uint8Array(await r.arrayBuffer())), mime: "audio/wav", model: `groq:${model}` };
}
async function voiceRssTts(text: string): Promise<Out> {
  const key = env("VOICERSS_KEY"); if (!key) throw new Http(0, "no key");
  const r = await fetch(`https://api.voicerss.org/?key=${encodeURIComponent(key)}&hl=ar-eg&c=MP3&f=44khz_16bit_mono&src=${encodeURIComponent(text.slice(0, 300))}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (!r.ok || buf.length < 500 || String.fromCharCode(...buf.subarray(0, 6)).startsWith("ERROR")) throw new Http(r.status || 502, "voicerss");
  return { audio_b64: b64(buf), mime: "audio/mpeg", model: "voicerss:ar-eg" };
}
export const PROVS: Prov[] = [
  { id: "gem", on: () => !!(env("GEMINI_API_KEY") || env("GEMINI_API_KEY_PRIMARY")), run: gemTts },
  { id: "groq", on: () => !!env("GROQ_API_KEY"), run: groqTts },
  { id: "voicerss", on: () => !!env("VOICERSS_KEY"), run: (t) => voiceRssTts(t) },
];
export async function speak(text: string, voice: string): Promise<{ ok: true } & Out & { provider: string; tried: string[] } | { ok: false; fallback: "device"; tried: string[] }> {
  const tried: string[] = [];
  for (const p of PROVS) {
    if (!p.on() || isCool(p.id)) continue;
    try { const o = await p.run(text, voice); return { ok: true, ...o, provider: p.id, tried }; }
    catch (e) {
      const st = e instanceof Http ? e.status : 0;
      tried.push(`${p.id}:${st}`);
      // 429/5xx/مفتاح/كوتة = راحة 5 دقايق؛ غير كده (مثلًا نص مرفوض) بنجرب اللي بعده بس
      if (st === 429 || st >= 500 || st === 401 || st === 403 || st === 0) cool.set(p.id, Date.now() + 5 * 60_000);
    }
  }
  return { ok: false, fallback: "device", tried };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return J({ error: "method" }, 405);
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const anon = createClient(env("SUPABASE_URL")!, env("SUPABASE_ANON_KEY")!);
  const { data: u } = await anon.auth.getUser(token);
  const uid = u?.user?.id; if (!uid) return J({ error: "auth" }, 401);
  let b: { text?: string; voice?: string } = {}; try { b = await req.json(); } catch { /* فاضي */ }
  const text = String(b.text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_CHARS);
  if (text.length < 1) return J({ error: "empty" }, 400);
  const sb = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: okRate } = await sb.rpc("sec_rate_hit", { p_key: `tts:${uid}`, p_max: 60, p_window_seconds: 3600 });
  if (okRate === false) return J({ ok: false, fallback: "device", reason: "rate" }, 200);
  return J(await speak(text, b.voice === "m" ? "m" : "f"));
});
