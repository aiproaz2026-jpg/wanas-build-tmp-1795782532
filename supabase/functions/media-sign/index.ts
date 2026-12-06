import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// تخزين الملفات الكبيرة (فوق 48 ميجا) على Backblaze B2 (مجاني بدون كارت) بدون ما المستخدم يحس.
// Secrets: B2_KEY_ID, B2_APP_KEY, B2_BUCKET, B2_ENDPOINT (مثلاً s3.eu-central-003.backblazeb2.com)
// POST (بتوكن المستخدم): {action:"status"} أو {action:"put", size, mime, name} -> رابط رفع موقّع
// GET ?r=b2/<uid>/<file> -> تحويل 302 لرابط تحميل موقّع (نفس رؤية chat-media العامة؛ المسار فيه uid + اسم عشوائي)
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info, range", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const MAX_PUT = 2 * 1024 * 1024 * 1024;

// SIGV4-BEGIN
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(data));
}
const awsEnc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
export async function presign(o: { method: string; host: string; path: string; region: string; accessKey: string; secretKey: string; expires: number; now: Date }): Promise<string> {
  const amzDate = o.now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${o.region}/s3/aws4_request`;
  const path = o.path.split("/").map((seg) => awsEnc(seg)).join("/");
  const q: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${o.accessKey}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(o.expires),
    "X-Amz-SignedHeaders": "host",
  };
  const cq = Object.keys(q).sort().map((k) => `${awsEnc(k)}=${awsEnc(q[k])}`).join("&");
  const cr = `${o.method}\n${path}\n${cq}\nhost:${o.host}\n\nhost\nUNSIGNED-PAYLOAD`;
  const sts = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await sha256(cr)}`;
  let k: ArrayBuffer | Uint8Array = enc.encode("AWS4" + o.secretKey);
  for (const part of [date, o.region, "s3", "aws4_request"]) k = await hmac(k, part);
  const sig = hex(await hmac(k, sts));
  return `https://${o.host}${path}?${cq}&X-Amz-Signature=${sig}`;
}
// SIGV4-END

// مزوّدين S3-compatible مجانيين بترتيب الأولوية. المرجع بيفضل "b2/<uid>/<file>" (الكلاينت مش بيتغيّر)،
// واسم الملف بيبدأ بكود المزوّد (tg- = Tigris) عشان القراءة والحذف يروحوا للمزوّد الصح.
export type Prov = { id: string; code: string; host: string; region: string; bucket: string; keyId: string; secret: string; quota: number };
export function providers(env: (k: string) => string | undefined): Prov[] {
  const out: Prov[] = [];
  const keyId = env("B2_KEY_ID"), appKey = env("B2_APP_KEY"), bucket = env("B2_BUCKET"), endpoint = env("B2_ENDPOINT");
  if (keyId && appKey && bucket && endpoint) {
    const host = endpoint.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    out.push({ id: "b2", code: "", host, region: host.split(".")[1] ?? "us-west-004", bucket, keyId, secret: appKey, quota: 9_000_000_000 });
  }
  const tk = env("TIGRIS_ACCESS_KEY_ID"), ts = env("TIGRIS_SECRET_ACCESS_KEY"), tb = env("TIGRIS_BUCKET"), te = env("TIGRIS_ENDPOINT");
  if (tk && ts && tb && te) {
    out.push({ id: "tigris", code: "tg-", host: te.replace(/^https?:\/\//, "").replace(/\/+$/, ""), region: "auto", bucket: tb, keyId: tk, secret: ts, quota: 4_500_000_000 });
  }
  return out;
}
/** المزوّد اللي شايل الملف حسب اسمه (ref = b2/<uid>/<file>). */
export function provFor(list: Prov[], ref: string): Prov | undefined {
  const file = ref.split("/").pop() ?? "";
  return list.find((x) => x.code && file.startsWith(x.code)) ?? list.find((x) => x.id === "b2");
}
/** المزوّدين اللي فيهم مساحة للحجم ده، بالترتيب. */
export function candidates(list: Prov[], usedBy: Record<string, number>, size: number): Prov[] {
  return list.filter((x) => (usedBy[x.id] ?? 0) + size <= x.quota);
}
const svc = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
async function usedAll(): Promise<Record<string, number>> {
  const m: Record<string, number> = {};
  try {
    const { data } = await svc().from("storage_usage").select("provider,bytes");
    for (const r of (data ?? []) as { provider: string; bytes: number }[]) m[r.provider] = Number(r.bytes ?? 0);
  } catch { /* بدون عدّاد = كأنه صفر */ }
  return m;
}
const REF = /^b2\/[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const provs = providers((k) => Deno.env.get(k));
  const url = new URL(req.url);
  if (req.method === "GET") {
    const r = url.searchParams.get("r") ?? "";
    if (!REF.test(r)) return J({ error: "bad ref" }, 400);
    const cfg = provFor(provs, r);
    if (!cfg) return J({ error: "big storage not configured" }, 503);
    const key = r.slice(3);
    const loc = await presign({ method: "GET", host: cfg.host, path: `/${cfg.bucket}/${key}`, region: cfg.region, accessKey: cfg.keyId, secretKey: cfg.secret, expires: 3600, now: new Date() });
    return new Response(null, { status: 302, headers: { ...cors, Location: loc, "Cache-Control": "private, max-age=300" } });
  }
  if (req.method !== "POST") return J({ error: "method" }, 405);
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const anon = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const { data: u } = await anon.auth.getUser(token);
  const uid = u?.user?.id;
  if (!uid) return J({ error: "auth" }, 401);
  let body: { action?: string; size?: number; mime?: string; name?: string; refs?: string[]; paths?: unknown; ttl?: number } = {};
  try { body = await req.json(); } catch { /* empty */ }
  if (body.action === "status") {
    const ok = candidates(provs, await usedAll(), 1);
    return J({ big: ok.length > 0, full: provs.length > 0 && ok.length === 0, providers: ok.map((x) => x.id) });
  }
  if (body.action === "put") {
    if (!provs.length) return J({ error: "big storage not configured" }, 503);
    // [sec] per-user cap on upload-URL minting (each call also bumps the shared quota counter)
    const { data: okRate } = await svc().rpc("sec_rate_hit", { p_key: `msput:${uid}`, p_max: 120, p_window_seconds: 3600 });
    if (okRate === false) return J({ error: "rate" }, 429);
    const size = Number(body.size ?? 0);
    if (!(size > 0) || size > MAX_PUT) return J({ error: "bad size" }, 400);
    const cands = candidates(provs, await usedAll(), size);
    if (!cands.length) return J({ error: "full" }, 507);
    const ext = ((body.name ?? "bin").split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
    const base = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const list = [];
    for (const c of cands) {
      const key = `${uid}/${c.code}${base}`;
      const put = await presign({ method: "PUT", host: c.host, path: `/${c.bucket}/${key}`, region: c.region, accessKey: c.keyId, secretKey: c.secret, expires: 7200, now: new Date() });
      list.push({ provider: c.id, ref: `b2/${key}`, method: "PUT", url: put, headers: { "content-type": body.mime || "application/octet-stream" } });
    }
    // العدّاد بيتزوّد على أول مزوّد (الأساسي)؛ لو الكلاينت وقع على التاني بيتحسب هو كمان عند confirm (تقدير متحفظ)
    try { await svc().rpc("storage_usage_add", { p: cands[0].id, b: size }); } catch { /* best effort */ }
    return J({ providers: list });
  }
  if (body.action === "confirm") {
    // الكلاينت بيقول المزوّد اللي رفع عليه فعلاً، فنصحّح العدّاد لو مش الأساسي
    const ref = String((body as { ref?: string }).ref ?? ""); const size = Number(body.size ?? 0);
    const c = REF.test(ref) && ref.startsWith(`b2/${uid}/`) ? provFor(provs, ref) : undefined;
    const first = candidates(provs, await usedAll(), 0)[0];
    if (c && first && c.id !== first.id && size > 0) {
      try { await svc().rpc("storage_usage_add", { p: c.id, b: size }); } catch { /* best effort (الأساسي اتحسب زيادة شوية، آمن) */ }
    }
    return J({ ok: true });
  }
  if (body.action === "delete") {
    // حذف ملفات المستخدم نفسه بس (b2/<uid>/...) بعد تعديل منشور
    if (!provs.length) return J({ error: "big storage not configured" }, 503);
    const refs = ((body as { refs?: unknown }).refs as string[] | undefined) ?? [];
    let deleted = 0;
    for (const r of refs.slice(0, 40)) {
      if (typeof r !== "string" || !REF.test(r) || !r.startsWith(`b2/${uid}/`)) continue;
      const c = provFor(provs, r)!;
      const del = await presign({ method: "DELETE", host: c.host, path: `/${c.bucket}/${r.slice(3)}`, region: c.region, accessKey: c.keyId, secretKey: c.secret, expires: 120, now: new Date() });
      try { const res = await fetch(del, { method: "DELETE" }); if (res.ok || res.status === 404) deleted++; } catch { /* best effort */ }
    }
    return J({ deleted });
  }
  if (body.action === "sign") {
    // توقيع دفعة مسارات من chat-media بعد فحص إن المستخدم مسموح له يشوفها.
    // الرد: { urls: { "<نفس المسار اللي اتبعت>": "<رابط موقّع>" }, ttl } — المسارات المرفوضة مش بتظهر (مش خطأ).
    const list = (Array.isArray(body.paths) ? body.paths : []) as unknown[];
    const paths = list
      .filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 400)
      .slice(0, 100);
    if (!paths.length) return J({ error: "paths" }, 400);
    const { data: okRate } = await svc().rpc("sec_rate_hit", { p_key: `msign:${uid}`, p_max: 600, p_window_seconds: 3600 });
    if (okRate === false) return J({ error: "rate" }, 429);
    const ttl = Math.min(Math.max(Number(body.ttl ?? 21600), 60), 86400);
    // نفس توكن المستخدم: RLS بتاعة المنشورات/الستوري/الكومنتات هي اللي بتحكم على الرؤية
    const asUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const admin = svc();
    const urls: Record<string, string> = {};
    await Promise.all(paths.map(async (raw) => {
      const path = raw.replace(/^chat-media\//, "");
      // مجلد المستخدم نفسه (رفع/معاينة/ميديا الذكاء الاصطناعي بتاعته) مسموح على طول
      let allowed = path.startsWith(`${uid}/`) || path.startsWith(`ai-video/${uid}/`);
      if (!allowed) {
        const [post, postMusic, story, comment, prof, group, dm] = await Promise.all([
          asUser.from("posts").select("id").eq("media_url", path).limit(1),
          asUser.from("posts").select("id").eq("music->>vc", path).limit(1),
          asUser.from("stories").select("id").eq("media_url", path).limit(1),
          asUser.from("comments").select("id").or(`image_url.eq.${path},video_url.eq.${path}`).limit(1),
          asUser.from("profiles").select("id").or(`avatar_url.eq.${path},cover_url.eq.${path},media_url.eq.${path},voice_path.eq.${path}`).limit(1),
          asUser.from("group_messages").select("id").eq("media_url", path).limit(1),
          asUser.from("direct_messages").select("id").eq("media_url", path).limit(1),
        ]);
        allowed = !!(post.data?.length || postMusic.data?.length || story.data?.length || comment.data?.length || prof.data?.length || group.data?.length || dm.data?.length);
      }
      if (!allowed) return;
      const { data: sg } = await admin.storage.from("chat-media").createSignedUrl(path, ttl);
      if (sg?.signedUrl) urls[raw] = sg.signedUrl;
    }));
    return J({ urls, ttl });
  }
  return J({ error: "action" }, 400);
});
