import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// صوت ونس: بيطلع توكن دخول غرفة من مزوّد صوت مجاني بدون كارت وبدون تسجيل دخول للمستخدمين.
// المزوّدات بالترتيب: livekit (Cloud Build). كل مزوّد له أسراره؛ لو سرّه مش موجود بيتخطى.
// Secrets: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const b64url = (b: ArrayBuffer | string) => {
  const bytes = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = "";
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

// مجموعة سيرفرات LiveKit: LIVEKIT_URL/KEY/SECRET ثم LIVEKIT_URL_2/KEY_2/SECRET_2 ... لحد 8.
// الغرفة بتتوزع على سيرفر ثابت بالـ hash عشان كل اللي فيها يبقوا على نفس السيرفر، ولو وقع بنحوّل للتالي.
type Srv = { name: string; url: string; key: string; secret: string };
function servers(): Srv[] {
  const out: Srv[] = [];
  for (let i = 1; i <= 8; i++) {
    const sfx = i === 1 ? "" : `_${i}`;
    const url = Deno.env.get(`LIVEKIT_URL${sfx}`), key = Deno.env.get(`LIVEKIT_API_KEY${sfx}`), secret = Deno.env.get(`LIVEKIT_API_SECRET${sfx}`);
    if (url && key && secret) out.push({ name: i === 1 ? "livekit" : `livekit${i}`, url, key, secret });
  }
  return out;
}
function orderedFor(room: string): Srv[] {
  const all = servers();
  if (!all.length) return [];
  let h = 0;
  for (const c of room) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const start = h % all.length;
  return [...all.slice(start), ...all.slice(0, start)];
}

async function livekitToken(identity: string, name: string, room: string, canPublish: boolean, role = "speaker", skip: string[] = [], sources?: string[]) {
  const srv = orderedFor(room).find((x) => !skip.includes(x.name));
  if (!srv) return null;
  const { url, key, secret } = srv;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({
    iss: key, sub: identity, name, metadata: JSON.stringify({ role }), nbf: now - 10, exp: now + 3600,
    video: { room, roomJoin: true, canPublish, canSubscribe: true, canPublishData: true, ...(sources ? { canPublishSources: sources } : {}) },
  }));
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${head}.${body}`));
  return { provider: srv.name, url, token: `${head}.${body}.${b64url(sig)}` };
}

async function signJwt(video: Record<string, unknown>, identity: string, key: string, secret: string) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: key, sub: identity, nbf: now - 10, exp: now + 300, video }));
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(sig)}`;
}

/** LiveKit server API (Twirp) — admin token scoped to one room. */
async function lk(method: string, room: string, payload: Record<string, unknown>) {
  // الإجراء بيتنفذ على كل سيرفر فيه الغرفة (الأساسي والبديل)، ونجاحه على واحد كفاية
  let last: unknown = null, ok: unknown = null;
  for (const srv of orderedFor(room)) {
    try { ok = await lkOne(srv, method, room, payload); break; } catch (e) { last = e; }
  }
  if (ok === null) throw last ?? new Error("no livekit server");
  return ok;
}
async function lkOne(srv: Srv, method: string, room: string, payload: Record<string, unknown>) {
  const base = srv.url.replace(/^wss:/, "https:").replace(/^ws:/, "http:").replace(/\/$/, "");
  const jwt = await signJwt({ roomAdmin: true, room, roomList: true }, "wanas-admin", srv.key, srv.secret);
  const r = await fetch(`${base}/twirp/livekit.RoomService/${method}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
    body: JSON.stringify({ room, ...payload }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`livekit ${method} ${r.status}: ${t.slice(0, 160)}`);
  try { return JSON.parse(t); } catch { return {}; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return J({ error: "محتاج تسجيل دخول" }, 401);
  { // [sec] 240 calls/min per user (token mint + room actions)
    const sk = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (sk) {
      const { data: okRate } = await createClient(Deno.env.get("SUPABASE_URL")!, sk).rpc("sec_rate_hit", { p_key: `vt:${u.user.id}`, p_max: 240, p_window_seconds: 60 });
      if (okRate === false) return J({ error: "كتير أوي، استنى شوية" }, 429);
    }
  }
  const { kind, id, exclude, action, target } = await req.json().catch(() => ({}));
  if (!["call", "vcall", "council", "squad", "live"].includes(kind) || typeof id !== "string") return J({ error: "طلب غير صحيح" }, 400);
  const room = `wanas-${kind}-${id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 80) || "room"}`;
  // دور المستخدم في المجلس (من قاعدة البيانات): المضيف/المشرف/المتحدث بيتكلموا، المستمع بيسمع بس.
  let role = "speaker";
  let isStaff = false;
  let mutedByMod = false;
  let guestMuted = false;
  const uid = u.user.id;
  if (kind === "call" || kind === "vcall") {
    // غرفة المكالمة = معرّفا الطرفين مرتبين؛ لازم تكون أحدهم، ومفيش حظر بينكم.
    const parts = id.length === 73 && id[36] === "-" ? [id.slice(0, 36), id.slice(37)] : [];
    if (!parts.includes(uid)) return J({ error: "مش طرف في المكالمة دي" }, 403);
    const other = parts[0] === uid ? parts[1] : parts[0];
    const { data: bl } = await sb.from("blocks").select("blocker_id").or(`and(blocker_id.eq.${uid},blocked_id.eq.${other}),and(blocker_id.eq.${other},blocked_id.eq.${uid})`).limit(1);
    if (bl && bl.length) return J({ error: "مينفعش مكالمة مع شخص محظور" }, 403);
  }
  if (kind === "squad") {
    const { data: sm } = await sb.from("squad_members").select("user_id").eq("squad_id", id).eq("user_id", uid).limit(1);
    if (!sm || !sm.length) return J({ error: "مش عضو في الشلة دي" }, 403);
  }
  if (kind === "council") {
    const { data: rm } = await sb.from("majlis_rooms").select("host_id,status,ended_at,deleted_at").eq("id", id).maybeSingle();
    if (!rm) return J({ error: "المجلس مش موجود" }, 404);
    if (rm.status === "ended" || rm.ended_at || rm.deleted_at) return J({ error: "المجلس انتهى" }, 410);
    const { data: mem } = await sb.from("majlis_members").select("role,left_at,banned_by,muted_by_mod").eq("room_id", id).eq("user_id", u.user.id).maybeSingle();
    if (mem?.banned_by && rm.host_id !== u.user.id) return J({ error: "اتطردت من المجلس ده" }, 403);
    const { data: rv } = await sb.from("majlis_rooms").select("visibility").eq("id", id).maybeSingle();
    if (rv?.visibility === "private" && rm.host_id !== u.user.id && !mem) return J({ error: "المجلس ده خاص" }, 403);
    if (rm.host_id === u.user.id) role = "host";
    else role = (mem?.role as string) ?? "listener";
    mutedByMod = !!mem?.muted_by_mod && rm.host_id !== u.user.id;
    isStaff = role === "host" || role === "moderator";
    const { data: ban } = await sb.from("majlis_bans").select("user_id").eq("room_id", id).eq("user_id", u.user.id).maybeSingle();
    if (ban) return J({ error: "تم منعك من المجلس ده" }, 403);
  }
  if (kind === "live") {
    // البث المباشر: المضيف بس بيذيع، الباقي مشاهدين (subscribe فقط). مستقل عن المجالس.
    const { data: ls } = await sb.from("live_sessions").select("host_id,status,ended_at,visibility").eq("id", id).maybeSingle();
    let lv: { host_id: string; status: string | null; ended_at: string | null; deleted_at?: string | null; visibility: string | null } | null = ls as never;
    if (!lv) {
      const { data: old } = await sb.from("majlis_rooms").select("host_id,status,ended_at,deleted_at,visibility").eq("id", id).maybeSingle();
      lv = old as never;
    }
    if (!lv) return J({ error: "البث مش موجود" }, 404);
    if (lv.status === "ended" || lv.ended_at || lv.deleted_at) return J({ error: "البث خلص" }, 410);
    if (lv.visibility === "private" && lv.host_id !== uid) return J({ error: "البث ده خاص" }, 403);
    role = lv.host_id === uid ? "host" : "listener";
    if (role === "listener") {
      // ضيف البث: لو المضيف قبله (حالته live) بياخد صلاحية النشر؛ والكتم من المضيف بيشيل صلاحية المايك على مستوى السيرفر
      const { data: gs } = await sb.from("live_guests").select("status,muted_by_host").eq("session_id", id).eq("user_id", uid).maybeSingle();
      if (gs?.status === "live") { role = "guest"; guestMuted = !!gs.muted_by_host; }
    }
  }
  if (action === "sync" && kind === "live") {
    // بعد أي تغيير في الضيف (قبول/إنهاء/كتم) بنقرأ قاعدة البيانات ونحدّث صلاحيات LiveKit فورًا. المضيف لأي مشارك، والضيف لنفسه.
    const who = typeof target === "string" && target ? target : uid;
    const { data: ls2 } = await sb.from("live_sessions").select("host_id").eq("id", id).maybeSingle();
    if (!ls2) return J({ error: "البث مش موجود" }, 404);
    if (who !== uid && ls2.host_id !== uid) return J({ error: "الإجراء ده للمضيف بس" }, 403);
    const { data: g2 } = await sb.from("live_guests").select("status,muted_by_host").eq("session_id", id).eq("user_id", who).maybeSingle();
    const isG = g2?.status === "live";
    const mutedG = isG && !!g2?.muted_by_host;
    try {
      await lk("UpdateParticipant", room, { identity: who, metadata: JSON.stringify({ role: isG ? "guest" : "listener" }), permission: { can_subscribe: true, can_publish: isG, can_publish_data: true, ...(mutedG ? { can_publish_sources: [1] } : {}) } }).catch(() => ({}));
      if (!isG || mutedG) {
        const lp = await lk("ListParticipants", room, {}).catch(() => ({ participants: [] }));
        const part = (lp.participants ?? []).find((x: { identity: string }) => x.identity === who);
        for (const t of part?.tracks ?? []) if (t.type === "AUDIO" || t.type === 0) await lk("MutePublishedTrack", room, { identity: who, track_sid: t.sid, muted: true }).catch(() => ({}));
      }
      return J({ ok: true, guest: isG, muted: mutedG });
    } catch (e) { return J({ error: String((e as Error).message) }, 502); }
  }
  if (action === "sync" && kind === "council") {
    // majlis-sync: بعد أي تغيير دور/كتم (RPC) بنعيد قراءة قاعدة البيانات ونحدّث صلاحيات LiveKit للعضو فورًا (بدون إعادة دخول)
    const who = typeof target === "string" && target ? target : uid;
    if (who !== uid && !isStaff) return J({ error: "الإجراء ده للمضيف أو المشرف بس" }, 403);
    const { data: rm3 } = await sb.from("majlis_rooms").select("host_id").eq("id", id).maybeSingle();
    const { data: m3 } = await sb.from("majlis_members").select("role,left_at,banned_by,muted_by_mod").eq("room_id", id).eq("user_id", who).maybeSingle();
    const roomName3 = `wanas-${kind}-${id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 80) || "room"}`;
    try {
      if (!m3 || m3.left_at || m3.banned_by) { await lk("RemoveParticipant", roomName3, { identity: who }).catch(() => ({})); return J({ ok: true, removed: true }); }
      const r3 = rm3?.host_id === who ? "host" : String(m3.role);
      const can = r3 !== "listener" && (!m3.muted_by_mod || r3 === "host");
      await lk("UpdateParticipant", roomName3, { identity: who, metadata: JSON.stringify({ role: r3 }), permission: { can_subscribe: true, can_publish: can, can_publish_data: true } }).catch(() => ({}));
      if (!can) {
        const lp = await lk("ListParticipants", roomName3, {}).catch(() => ({ participants: [] }));
        const part = (lp.participants ?? []).find((x: { identity: string }) => x.identity === who);
        for (const t of part?.tracks ?? []) if (t.type === "AUDIO" || t.type === 0) await lk("MutePublishedTrack", roomName3, { identity: who, track_sid: t.sid, muted: true }).catch(() => ({}));
      }
      return J({ ok: true, role: r3, canPublish: can });
    } catch (e) { return J({ error: String((e as Error).message) }, 502); }
  }
  if (action) {
    if (kind !== "council" || !isStaff) return J({ error: "الإجراء ده للمضيف أو المشرف بس" }, 403);
    if (typeof target !== "string" || target === u.user.id) return J({ error: "عضو غير صحيح" }, 400);
    const { data: rm2 } = await sb.from("majlis_rooms").select("host_id").eq("id", id).maybeSingle();
    if (target === rm2?.host_id) return J({ error: "مينفعش تتحكم في المضيف" }, 403);
    const roomName = `wanas-${kind}-${id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 80) || "room"}`;
    try {
      if (action === "mute") {
        const lp = await lk("ListParticipants", roomName, {});
        const part = (lp.participants ?? []).find((x: { identity: string }) => x.identity === target);
        for (const t of part?.tracks ?? []) if (t.type === "AUDIO" || t.type === 0) await lk("MutePublishedTrack", roomName, { identity: target, track_sid: t.sid, muted: true });
      } else if (action === "promote" || action === "demote") {
        const nr = action === "promote" ? "speaker" : "listener";
        const { error: e1 } = await sb.from("majlis_members").update({ role: nr }).eq("room_id", id).eq("user_id", target);
        if (e1) return J({ error: e1.message }, 403);
        await lk("UpdateParticipant", roomName, { identity: target, metadata: JSON.stringify({ role: nr }), permission: { can_subscribe: true, can_publish: nr === "speaker", can_publish_data: true } }).catch(() => ({}));
      } else if (action === "kick") {
        await sb.from("majlis_members").update({ left_at: new Date().toISOString(), banned_by: u.user.id }).eq("room_id", id).eq("user_id", target);
        await lk("RemoveParticipant", roomName, { identity: target }).catch(() => ({}));
      } else return J({ error: "إجراء غير معروف" }, 400);
      return J({ ok: true });
    } catch (e) {
      return J({ error: String((e as Error).message) }, 502);
    }
  }
  const { data: p } = await sb.from("profiles").select("display_name, username").eq("id", u.user.id).maybeSingle();
  const name = p?.display_name ?? p?.username ?? "ونس";
  const skip: string[] = Array.isArray(exclude) ? exclude : [];
  const providers: Array<() => Promise<{ provider: string; url: string; token: string } | null>> = [
    () => (livekitToken(u.user.id, name, room, role !== "listener" && !mutedByMod, role, skip, guestMuted ? ["camera"] : undefined)),
  ];
  for (const make of providers) {
    const s = await make();
    if (s) return J({ ...s, room, identity: u.user.id, name, role });
  }
  return J({ error: "مفيش مزوّد صوت متاح دلوقتي" }, 503);
});
