import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// ترجمة الكليبات (Gemini، طبقة مجانية): سطور بتوقيت من كلام الفيديو، بتتحفظ مرة واحدة لكل فيديو.
// POST {post: uuid} بتوكن المستخدم -> {ok, cues:[{s,e,t}]} أو {ok:true, cues:[], none:true}
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const MODELS = [Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-latest", "gemini-flash-latest", "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];
const MAX_BYTES = 14 * 1024 * 1024;

function b64(buf: Uint8Array) {
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

// حارس الهلوسة: جمل الترجمات الجاهزة ("اشترك في القناة"، "ترجمة نانسي قنقر"...) مش كلام الفيديو
const HALLU = /اشترك(وا)? في (ال)?قناة|لا تنسوا? (الاشتراك|الاعجاب)|ترجم(ة|ه) نانسي قنقر|شكرا لمشاهدتكم|الى اللقاء في (الحلقة|الفيديو) القادم|subtitles? by|thanks? for watching|please subscribe|amara org|transcribed by|^copyright\b|^www /i;
const dropHallu = (cs: Cue[]) => cs.filter((c) => !HALLU.test(String(c.t ?? "").replace(/[\u064B-\u065F\u0640]/g, "").replace(/\s+/g, " ").trim()));

type Cue = { s: number; e: number; t: string };
function clean(raw: unknown): Cue[] {
  if (!Array.isArray(raw)) return [];
  const out: Cue[] = [];
  for (const c of raw as Record<string, unknown>[]) {
    const s = Number(c?.s), e = Number(c?.e), t = String(c?.t ?? "").trim();
    if (!t || !isFinite(s) || !isFinite(e) || e <= s || s < 0) continue;
    out.push({ s: Math.round(s * 10) / 10, e: Math.round(e * 10) / 10, t: t.slice(0, 160) });
    if (out.length >= 300) break;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return J({ ok: false, error: "سجّل دخولك الأول" }, 401);
  const { post } = await req.json().catch(() => ({}));
  if (typeof post !== "string" || !/^[0-9a-f-]{36}$/.test(post)) return J({ ok: false, error: "طلب غير صحيح" }, 400);
  // RLS: لو مش من حقه يشوف المنشور، مش هيرجع صف
  const { data: row } = await sb.from("posts").select("media_url, media_type").eq("id", post).is("deleted_at", null).maybeSingle();
  const path = (row as { media_url?: string | null } | null)?.media_url ?? "";
  const mt = String((row as { media_type?: string | null } | null)?.media_type ?? "");
  if (path && mt && !/video|reel|clip/i.test(mt) && !/\.(mp4|mov|webm)$/i.test(path)) return J({ ok: true, cues: [], none: true, reason: "not_video" });
  if (!path || path.includes("..") || path.startsWith("b2/") || /^https?:/i.test(path)) return J({ ok: true, cues: [], none: true, reason: "unsupported" });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const ck = `captions:${path}`;
  const { data: cached } = await admin.from("ai_cache").select("value").eq("key", ck).maybeSingle();
  if (cached?.value) { try { return J({ ok: true, cues: JSON.parse(cached.value), cached: true }); } catch { /* كمّل */ } }
  const { data: okRate } = await admin.rpc("sec_rate_hit", { p_key: `captions:${u.user.id}`, p_max: 20, p_window_seconds: 3600 }); // [sec]
  if (okRate === false) return J({ ok: false, error: "كتير أوي، جرّب بعد شوية" }, 429);
  // بوابة الذكاء المجانية أولًا: تفريغ بتوقيت (whisper) بعد حارس "مفيش كلام"، وبعدها موديلات فيديو مباشرة، وبعدين Gemini القديم.
  const gw = async (body: Record<string, unknown>) => {
    try {
      const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/ai-gateway`, { method: "POST", headers: { authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "content-type": "application/json" }, body: JSON.stringify({ budget_ms: 55000, ...body }), signal: AbortSignal.timeout(65000) });
      return await r.json().catch(() => ({}));
    } catch { return {}; }
  };
  const dl0 = await admin.storage.from("chat-media").download(path);
  if (dl0.data && !dl0.error) {
    const by0 = new Uint8Array(await dl0.data.arrayBuffer());
    if (by0.length <= MAX_BYTES) {
      const ext0 = (path.split(".").pop() ?? "mp4").toLowerCase();
      const mime0 = ext0 === "webm" ? "video/webm" : ext0 === "mov" ? "video/quicktime" : "video/mp4";
      const b0 = b64(by0); // مرة واحدة (الفيديو 14 ميجا => base64 ضخم)
      const sp = await gw({ pool: "speech", audio_b64: b0, mime: mime0 });
      if (sp?.ok && sp.none) { await admin.from("ai_cache").upsert({ key: ck, kind: "captions", value: "[]" }); return J({ ok: true, cues: [], none: true }); }
      if (sp?.ok && Array.isArray(sp.segments) && sp.segments.length) {
        const cues = dropHallu(clean(sp.segments));
        if (cues.length) { await admin.from("ai_cache").upsert({ key: ck, kind: "captions", value: JSON.stringify(cues) }); return J({ ok: true, cues, provider: sp.model }); }
      }
      const vp = await gw({ pool: "video", video_b64: b0, mime: mime0, prompt: "Transcribe the speech in this video into short timed caption lines (max ~8 words each), in the language spoken (Egyptian Arabic stays Egyptian Arabic in Arabic script). Return ONLY a JSON array like [{\"s\":0.0,\"e\":2.4,\"t\":\"text\"}] where s and e are seconds from the start. If there is no speech, return []." });
      if (vp?.ok) {
        let cues: Cue[] = [];
        try { cues = dropHallu(clean(JSON.parse(String(vp.text).replace(/^```(?:json)?\s*|\s*```$/g, "")))); } catch { /* كمّل */ }
        if (cues.length) { await admin.from("ai_cache").upsert({ key: ck, kind: "captions", value: JSON.stringify(cues) }); return J({ ok: true, cues, provider: vp.model }); }
      }
    }
  }
  const keys = [Deno.env.get("GEMINI_API_KEY"), Deno.env.get("GEMINI_API_KEY_PRIMARY")].filter((k, i, a): k is string => !!k && a.indexOf(k) === i);
  if (!keys.length) return J({ ok: false, error: "الترجمة مش متاحة دلوقتي" }, 503);
  const dl = await admin.storage.from("chat-media").download(path);
  if (dl.error || !dl.data) return J({ ok: false, error: "مقدرناش نوصل للفيديو" }, 404);
  const bytes = new Uint8Array(await dl.data.arrayBuffer());
  if (bytes.length > MAX_BYTES) return J({ ok: true, cues: [], none: true, reason: "too_big" });
  const ext = (path.split(".").pop() ?? "mp4").toLowerCase();
  const mime = ext === "webm" ? "video/webm" : ext === "mov" ? "video/quicktime" : "video/mp4";
  const prompt = "Transcribe the speech in this video into short timed caption lines (max ~8 words each), in the language spoken (Egyptian Arabic stays Egyptian Arabic in Arabic script). Return ONLY a JSON array like [{\"s\":0.0,\"e\":2.4,\"t\":\"text\"}] where s and e are seconds from the start. If there is no speech, return [].";
  const errs: string[] = [];
  for (const [key, m] of keys.flatMap((k) => MODELS.map((mm) => [k, mm] as const))) {
    let r: Response;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: "POST", headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: b64(bytes) } }] }], generationConfig: { temperature: 0, maxOutputTokens: 8000, responseMimeType: "application/json", thinkingConfig: { thinkingBudget: 0 } } }),
        signal: AbortSignal.timeout(55000),
      });
    } catch (e) { errs.push(m + ":" + String(e).slice(0, 60)); continue; }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { errs.push(m + ":" + r.status); continue; }
    const txt = (d?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("").trim();
    let cues: Cue[] = [];
    try { cues = clean(JSON.parse(txt)); } catch { errs.push(m + ":parse"); continue; }
    await admin.from("ai_cache").upsert({ key: ck, kind: "captions", value: JSON.stringify(cues) });
    return J({ ok: true, cues, none: cues.length === 0 });
  }
  // احتياطي مجاني: Cloudflare Workers AI (Whisper)
  const cfId = Deno.env.get("CF_ACCOUNT_ID"), cfTok = Deno.env.get("CF_API_TOKEN");
  if (cfId && cfTok) {
    try {
      const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cfId}/ai/run/@cf/openai/whisper-large-v3-turbo`, {
        method: "POST", headers: { Authorization: `Bearer ${cfTok}`, "content-type": "application/json" },
        body: JSON.stringify({ audio: b64(bytes), language: "ar", task: "transcribe" }),
        signal: AbortSignal.timeout(60000),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d?.success !== false) {
        const segs = (d?.result?.segments ?? []) as { start?: number; end?: number; text?: string }[];
        let cues = clean(segs.map((x) => ({ s: x.start, e: x.end, t: x.text })));
        if (!cues.length && typeof d?.result?.text === "string" && d.result.text.trim()) cues = [{ s: 0, e: 4, t: d.result.text.trim().slice(0, 160) }];
        await admin.from("ai_cache").upsert({ key: ck, kind: "captions", value: JSON.stringify(cues) });
        return J({ ok: true, cues, none: cues.length === 0, via: "cf" });
      }
      errs.push("cf:" + r.status + " " + JSON.stringify(d?.errors ?? "").slice(0, 120));
    } catch (e) { errs.push("cf:" + String(e).slice(0, 80)); }
  } else errs.push("cf:not-configured");
  return J({ ok: false, error: "الترجمة فشلت دلوقتي — جرّب بعد شوية", detail: errs }, 502);
});
