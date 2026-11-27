import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// صوت ونس: بيطلع توكن دخول غرفة من مزوّد صوت مجاني بدون كارت وبدون تسجيل دخول للمستخدمين.
// المزوّدات بالترتيب: livekit (Cloud Build). كل مزوّد له أسراره؛ لو سرّه مش موجود بيتخطى.
// Secrets: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET (+ نفس الثلاثة بلاحقة _2 حتى _8 لمشاريع إضافية)
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const b64url = (b: ArrayBuffer | string) => {
  const bytes = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = "";
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function livekitToken(identity: string, name: string, room: string, canPublish: boolean) {
  // مشاريع LiveKit المتعددة: LIVEKIT_* ثم _2.._8. الغرفة بتتوزع على مشروع ثابت (hash اسمها) عشان كل المشاركين يدخلوا نفس المشروع.
  const sets: Array<{ url: string; key: string; secret: string }> = [];
  for (const sfx of ["", "_2", "_3", "_4", "_5", "_6", "_7", "_8"]) {
    const u = Deno.env.get(`LIVEKIT_URL${sfx}`), k = Deno.env.get(`LIVEKIT_API_KEY${sfx}`), sc = Deno.env.get(`LIVEKIT_API_SECRET${sfx}`);
    if (u && k && sc) sets.push({ url: u, key: k, secret: sc });
  }
  if (!sets.length) return null;
  let h = 0;
  for (const ch of room) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const { url, key, secret } = sets[h % sets.length];
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({
    iss: key, sub: identity, name, nbf: now - 10, exp: now + 4 * 3600,
    video: { room, roomJoin: true, canPublish, canSubscribe: true, canPublishData: true },
  }));
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${head}.${body}`));
  return { provider: "livekit", url, token: `${head}.${body}.${b64url(sig)}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return J({ error: "محتاج تسجيل دخول" }, 401);
  const { kind, id, exclude } = await req.json().catch(() => ({}));
  if (!["call", "council", "squad"].includes(kind) || typeof id !== "string") return J({ error: "طلب غير صحيح" }, 400);
  const room = `wanas-${kind}-${id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 48) || "room"}`;
  const { data: p } = await sb.from("profiles").select("display_name, username").eq("id", u.user.id).maybeSingle();
  const name = p?.display_name ?? p?.username ?? "ونس";
  const skip: string[] = Array.isArray(exclude) ? exclude : [];
  const providers: Array<() => Promise<{ provider: string; url: string; token: string } | null>> = [
    () => (skip.includes("livekit") ? Promise.resolve(null) : livekitToken(u.user.id, name, room, true)),
  ];
  for (const make of providers) {
    const s = await make();
    if (s) return J({ ...s, room, identity: u.user.id, name });
  }
  return J({ error: "مفيش مزوّد صوت متاح دلوقتي" }, 503);
});
