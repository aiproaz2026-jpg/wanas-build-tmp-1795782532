import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// توليد فيديو بمزوّدين مجانيين (بمفتاح مجاني من المستخدم، بدون كارت). المفاتيح في secrets الدالة بس:
//   AGNES_API_KEY  (agnes-video-2.5-flash، 720P، 4-12 ثانية)  |  BIGMODEL_API_KEY (cogvideox-flash)
// الطلب: {action:"start", prompt, seconds?}  ->  {id}      |  {action:"poll", id} -> {status:"pending"|"completed"|"failed", url?, progress?}
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const AGNES = Deno.env.get("AGNES_API_KEY"); const BIG = Deno.env.get("BIGMODEL_API_KEY");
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
async function poll(id: string): Promise<{ status: string; url?: string; progress?: number; note?: string }> {
  const [prov, vid] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  try {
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
    return J(await poll(body.id));
  }
  const prompt = String(body.prompt ?? "").trim().slice(0, 600);
  if (!prompt) return J({ error: "اكتب وصف الفيديو" }, 400);
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (svc) {
    const adm = createClient(Deno.env.get("SUPABASE_URL")!, svc);
    const { data: n } = await adm.rpc("ai_usage_bump", { p_user: u.user.id, p_kind: "video" });
    if (typeof n === "number" && n > Number(Deno.env.get("AI_VIDEO_DAILY_CAP") ?? 5)) return J({ error: "وصلت للحد اليومي لتوليد الفيديو. جرّب بكرة." }, 429);
  }
  const secs = String(Math.max(4, Math.min(8, Number(body.seconds) || 5)));
  const notes: string[] = [];
  { const ls = Math.max(2, Math.min(4, Number(body.seconds) || 3));
    const a = await ltxTry(prompt, ls, null, u.user.id); if (a.id) return J({ id: a.id }); notes.push(a.note);
    const hf = Deno.env.get("HF_TOKEN"); if (hf) { const b = await ltxTry(prompt, ls, hf, u.user.id); if (b.id) return J({ id: b.id }); notes.push(b.note); } }
  if (AGNES) { const r = await startAgnes(prompt, secs); if (r.id) return J({ id: r.id }); notes.push(r.note); }
  if (BIG) { const r = await startBig(prompt); if (r.id) return J({ id: r.id }); notes.push(r.note); }
  console.log("ai-video start failed", notes.join(" | "));
  return J({ error: BUSY, ...(body.debug ? { trace: notes } : {}) }, 502);
});
