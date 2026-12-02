import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// تخزين الملفات الكبيرة (فوق 48 ميجا) على Backblaze B2 (مجاني بدون كارت) بدون ما المستخدم يحس.
// Secrets: B2_KEY_ID, B2_APP_KEY, B2_BUCKET, B2_ENDPOINT (مثلاً s3.eu-central-003.backblazeb2.com)
// POST (بتوكن المستخدم): {action:"status"} أو {action:"put", size, mime, name} -> رابط رفع موقّع
// GET ?r=b2/<uid>/<file> -> تحويل 302 لرابط تحميل موقّع (نفس رؤية chat-media العامة؛ المسار فيه uid + اسم عشوائي)
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info, range", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const QUOTA_BYTES = 9_000_000_000; // 90% of the 10GB free tier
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

function b2cfg() {
  const keyId = Deno.env.get("B2_KEY_ID"), appKey = Deno.env.get("B2_APP_KEY"), bucket = Deno.env.get("B2_BUCKET"), endpoint = Deno.env.get("B2_ENDPOINT");
  if (!keyId || !appKey || !bucket || !endpoint) return null;
  const host = endpoint.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const region = host.split(".")[1] ?? "us-west-004";
  return { keyId, appKey, bucket, host, region };
}
const svc = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
async function used(): Promise<number> {
  try {
    const { data } = await svc().from("storage_usage").select("bytes").eq("provider", "b2").maybeSingle();
    return Number(data?.bytes ?? 0);
  } catch { return 0; }
}
const REF = /^b2\/[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const cfg = b2cfg();
  const url = new URL(req.url);
  if (req.method === "GET") {
    const r = url.searchParams.get("r") ?? "";
    if (!REF.test(r)) return J({ error: "bad ref" }, 400);
    if (!cfg) return J({ error: "big storage not configured" }, 503);
    const key = r.slice(3);
    const loc = await presign({ method: "GET", host: cfg.host, path: `/${cfg.bucket}/${key}`, region: cfg.region, accessKey: cfg.keyId, secretKey: cfg.appKey, expires: 3600, now: new Date() });
    return new Response(null, { status: 302, headers: { ...cors, Location: loc, "Cache-Control": "private, max-age=300" } });
  }
  if (req.method !== "POST") return J({ error: "method" }, 405);
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const anon = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const { data: u } = await anon.auth.getUser(token);
  const uid = u?.user?.id;
  if (!uid) return J({ error: "auth" }, 401);
  let body: { action?: string; size?: number; mime?: string; name?: string; refs?: string[] } = {};
  try { body = await req.json(); } catch { /* empty */ }
  if (body.action === "status") {
    const full = (await used()) >= QUOTA_BYTES;
    return J({ big: !!cfg && !full, full });
  }
  if (body.action === "put") {
    if (!cfg) return J({ error: "big storage not configured" }, 503);
    // [sec] per-user cap on upload-URL minting (each call also bumps the shared quota counter)
    const { data: okRate } = await svc().rpc("sec_rate_hit", { p_key: `msput:${uid}`, p_max: 120, p_window_seconds: 3600 });
    if (okRate === false) return J({ error: "rate" }, 429);
    const size = Number(body.size ?? 0);
    if (!(size > 0) || size > MAX_PUT) return J({ error: "bad size" }, 400);
    if ((await used()) + size > QUOTA_BYTES) return J({ error: "full" }, 507);
    const ext = ((body.name ?? "bin").split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
    const file = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const key = `${uid}/${file}`;
    const put = await presign({ method: "PUT", host: cfg.host, path: `/${cfg.bucket}/${key}`, region: cfg.region, accessKey: cfg.keyId, secretKey: cfg.appKey, expires: 7200, now: new Date() });
    try { await svc().rpc("storage_usage_add", { p: "b2", b: size }); } catch { /* best effort */ }
    return J({ providers: [{ provider: "b2", ref: `b2/${key}`, method: "PUT", url: put, headers: { "content-type": body.mime || "application/octet-stream" } }] });
  }
  if (body.action === "delete") {
    // حذف ملفات المستخدم نفسه بس (b2/<uid>/...) بعد تعديل منشور
    if (!cfg) return J({ error: "big storage not configured" }, 503);
    const refs = ((body as { refs?: unknown }).refs as string[] | undefined) ?? [];
    let deleted = 0;
    for (const r of refs.slice(0, 40)) {
      if (typeof r !== "string" || !REF.test(r) || !r.startsWith(`b2/${uid}/`)) continue;
      const del = await presign({ method: "DELETE", host: cfg.host, path: `/${cfg.bucket}/${r.slice(3)}`, region: cfg.region, accessKey: cfg.keyId, secretKey: cfg.appKey, expires: 120, now: new Date() });
      try { const res = await fetch(del, { method: "DELETE" }); if (res.ok || res.status === 404) deleted++; } catch { /* best effort */ }
    }
    return J({ deleted });
  }
  return J({ error: "action" }, 400);
});
