import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// توليد فيديو بمزوّدين مجانيين (بمفتاح مجاني من المستخدم، بدون كارت). المفاتيح في secrets الدالة بس:
//   AGNES_API_KEY  (agnes-video-2.5-flash، 720P، 4-12 ثانية)  |  BIGMODEL_API_KEY (cogvideox-flash)
// الطلب: {action:"start", prompt, seconds?}  ->  {id}      |  {action:"poll", id} -> {status:"pending"|"completed"|"failed", url?, progress?}
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const AGNES = Deno.env.get("AGNES_API_KEY"); const BIG = Deno.env.get("BIGMODEL_API_KEY");
const REP = Deno.env.get("REPLICATE_API_TOKEN");
const NOV = Deno.env.get("NOVAI_API_KEY");
const AG_BASE = "https://apihub.agnes-ai.com";
const BUSY = "مولّد الفيديو مشغول دلوقتي، جرّب بعد دقيقة.";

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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return J({ error: "سجّل دخولك الأول" }, 401);
  const body = await req.json().catch(() => ({}));
  if (body.action === "poll") {
    if (typeof body.id !== "string" || !body.id.includes(":")) return J({ error: "طلب غلط" }, 400);
    return J(await poll(body.id, u.user.id));
  }
  const prompt = String(body.prompt ?? "").trim().slice(0, 600);
  if (!prompt) return J({ error: "اكتب وصف الفيديو" }, 400);
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const adm = svc ? createClient(Deno.env.get("SUPABASE_URL")!, svc) : null;
  const cap = Number(Deno.env.get("AI_VIDEO_DAILY_CAP") ?? 5);
  // الحد اليومي بيتحسب على الفيديوهات اللي اتولّدت فعلًا (محاولة فاشلة ما بتتحسبش)
  if (adm) {
    const { data: row } = await adm.from("ai_usage").select("count").eq("user_id", u.user.id).eq("kind", "video").eq("day", new Date().toISOString().slice(0, 10)).maybeSingle();
    if (row && Number(row.count) >= cap) return J({ error: "وصلت للحد اليومي لتوليد الفيديو. جرّب بكرة." }, 429);
  }
  const okId = async (id: string) => { if (adm) await adm.rpc("ai_usage_bump", { p_user: u.user.id, p_kind: "video" }); return J({ id }); };
  const secs = String(Math.max(4, Math.min(8, Number(body.seconds) || 5)));
  const notes: string[] = [];
  const only = (body.debug && Deno.env.get("WANAS_DEBUG") === "1") ? String(body.only ?? "") : "";
  const want = (k: string) => !only || only === k;
  if (want("rep") && REP) { const r = await startRep(prompt); if (r.id) return await okId(r.id!); notes.push(r.note); }
  if (want("ltx")) { const ls = Math.max(2, Math.min(4, Number(body.seconds) || 3));
    const a = await ltxTry(prompt, ls, null, u.user.id); if (a.id) return await okId(a.id!); notes.push(a.note);
    const hf = Deno.env.get("HF_TOKEN"); if (hf) { const b = await ltxTry(prompt, ls, hf, u.user.id); if (b.id) return await okId(b.id!); notes.push(b.note); } }
  if (want("nov") && NOV) { const r = await startNov(prompt); if (r.id) return await okId(r.id!); notes.push(r.note); }
  if (want("anim")) { const a = await animTry(prompt, null, u.user.id); if (a.id) return await okId(a.id!); notes.push(a.note);
    const hf = Deno.env.get("HF_TOKEN"); if (hf) { const b = await animTry(prompt, hf, u.user.id); if (b.id) return await okId(b.id!); notes.push(b.note); } }
  if (only) return J({ error: BUSY, trace: notes }, 502);
  if (AGNES) { const r = await startAgnes(prompt, secs); if (r.id) return await okId(r.id!); notes.push(r.note); }
  if (BIG) { const r = await startBig(prompt); if (r.id) return await okId(r.id!); notes.push(r.note); }
  console.log("ai-video start failed", notes.join(" | "));
  return J({ error: BUSY, ...((body.debug && Deno.env.get("WANAS_DEBUG") === "1") ? { trace: notes } : {}) }, 502);
});
