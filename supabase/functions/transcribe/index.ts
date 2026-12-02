import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// تفريغ الرسائل الصوتية لنص (Gemini، طبقة مجانية) + كاش دائم عشان نفس الفويس ما يتفرّغش مرتين.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const MODELS = [Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-latest", "gemini-flash-latest", "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];
const MIME: Record<string, string> = { m4a: "audio/mp4", mp4: "audio/mp4", aac: "audio/aac", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", webm: "audio/webm", "3gp": "audio/3gpp" };

// جمل اختتام معروفة بتتألّف لما مفيش كلام (الحارس الكامل في ai-gateway/guard.ts)
const HALLUC = /(اشترك(وا)? في (ال)?قناة|ترجمة نانسي قنقر|شكرا لمشاهدتكم|thanks? for watching|subtitles? by|amara\.org)/;
function b64(buf: Uint8Array) {
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return J({ ok: false, error: "سجّل دخولك الأول" }, 401);
  const { path, bucket } = await req.json().catch(() => ({}));
  if (typeof path !== "string" || !path || path.includes("..")) return J({ ok: false, error: "طلب غير صحيح" }, 400);
  let bk = "chat-media";
  let objPath = path;
  if (path.startsWith("dm-media/")) { bk = "dm-media"; objPath = path.slice("dm-media/".length); } else if (bucket === "dm-media") bk = "dm-media";
  if (bk === "dm-media") objPath = objPath;
  const objPath0 = path.startsWith("dm-media/") ? path.slice(9) : path;
  // لازم الفويس يكون بتاعك أو في محادثة/قصة/منشور تقدر تشوفه (RLS بيحدد).
  let allowed = objPath0.split("/")[0] === u.user.id;
  for (const [t, col] of [["direct_messages", "media_url"], ["group_messages", "media_url"], ["stories", "media_url"], ["posts", "media_url"]] as const) {
    if (allowed) break;
    const { data: row } = await sb.from(t).select("id").eq(col, path).limit(1);
    if (row && row.length) allowed = true;
  }
  if (!allowed) return J({ ok: false, error: "مش من حقك تفرّغ الفويس ده" }, 403);
  // التحميل بصلاحيات المستخدم نفسه: لو مش من حقه يسمع الفويس، التفريغ مش هيشتغل.
  const dl = await sb.storage.from(bk).download(objPath);
  if (dl.error || !dl.data) return J({ ok: false, error: "مقدرناش نوصل للفويس ده" }, 403);
  const bytes = new Uint8Array(await dl.data.arrayBuffer());
  if (bytes.length > 12 * 1024 * 1024) return J({ ok: false, error: "الفويس كبير على التفريغ" }, 413);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map((x) => x.toString(16).padStart(2, "0")).join("");
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const ck = `transcribe:${hash}`;
  const { data: cached } = await admin.from("ai_cache").select("value").eq("key", ck).maybeSingle();
  if (cached?.value) return J({ ok: true, text: cached.value, cached: true });
  const { data: okRate } = await admin.rpc("sec_rate_hit", { p_key: `transcribe:${u.user.id}`, p_max: 60, p_window_seconds: 3600 }); // [sec]
  if (okRate === false) return J({ ok: false, error: "كتير أوي، جرّب بعد شوية" }, 429);
  const ext = (path.split(".").pop() ?? "m4a").toLowerCase();
  const mime = (dl.data.type && dl.data.type.startsWith("audio/") ? dl.data.type : MIME[ext]) ?? "audio/mp4";
  // بوابة الذكاء المجانية (ai-gateway): تدوير على موديلات كتير + حارس "مفيش كلام". Gemini احتياطي بعدها.
  try {
    const gr = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/ai-gateway`, {
      method: "POST", headers: { authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "content-type": "application/json" },
      body: JSON.stringify({ pool: "speech", audio_b64: b64(bytes), mime, budget_ms: 60000 }), signal: AbortSignal.timeout(70000),
    });
    const g = await gr.json().catch(() => ({}));
    if (g?.ok) {
      let t = g.none ? "" : String(g.text ?? "").trim();
      let used = g.model ?? null;
      if (!t && bytes.length > 20 * 1024) {
        // موديل قال "مفيش كلام" على فويس فيه كلام فعلاً؟ بنسأل موديل تاني قبل ما نعتبرها فاضية
        try {
          const gr2 = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/ai-gateway`, {
            method: "POST", headers: { authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "content-type": "application/json" },
            body: JSON.stringify({ pool: "speech", audio_b64: b64(bytes), mime, budget_ms: 40000 }), signal: AbortSignal.timeout(50000),
          });
          const g2 = await gr2.json().catch(() => ({}));
          if (g2?.ok && !g2.none && String(g2.text ?? "").trim()) { t = String(g2.text).trim(); used = g2.model ?? null; }
        } catch { /* نسيبها فاضية */ }
        // لسه فاضية؟ مش بنخزّنها في الكاش للصوت الكبير (ممكن يكون فشل مؤقت مش مفيش كلام)
        if (!t) return J({ ok: true, text: "(بدون كلام)", provider: used });
      }
      await admin.from("ai_cache").upsert({ key: ck, kind: "transcribe", value: t || "(بدون كلام)" });
      return J({ ok: true, text: t || "(بدون كلام)", provider: used });
    }
  } catch { /* كمّل على Gemini */ }
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return J({ ok: false, error: "التفريغ مش متاح دلوقتي" }, 503);
  const prompt = "Transcribe this voice message exactly as spoken, in the language spoken (Egyptian Arabic stays Egyptian Arabic, written in Arabic script). Return ONLY the transcript text, no commentary. If there is no speech, return an empty string.";
  const errs: string[] = [];
  for (const m of MODELS) {
    let r: Response;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: "POST", headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: b64(bytes) } }] }], generationConfig: { temperature: 0, maxOutputTokens: 2000, thinkingConfig: { thinkingBudget: 0 } } }),
        signal: AbortSignal.timeout(25000),
      });
    } catch (e) { errs.push(m + ":" + String(e).slice(0, 60)); continue; }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { errs.push(m + ":" + r.status + " " + (d?.error?.message ?? "").slice(0, 80)); continue; }
    let out = (d?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("").trim();
    if (HALLUC.test(out.replace(/[\u064B-\u065F\u0640]/g, "").replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase())) out = ""; // حارس بسيط لو Gemini ألّف جملة اختتام
    await admin.from("ai_cache").upsert({ key: ck, kind: "transcribe", value: out || "(بدون كلام)" });
    return J({ ok: true, text: out || "(بدون كلام)" });
  }
  return J({ ok: false, error: "التفريغ فشل دلوقتي — جرّب بعد شوية", detail: errs }, 502);
});
