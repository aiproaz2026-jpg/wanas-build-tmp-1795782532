import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
// prayer.ts = نسخة من lib/prayer.ts (انسخها بـ scripts/sync-prayer-fn.sh بعد أي تعديل)
import { drainFcmRows } from "./fcm.ts";
import { drainExtendedRows, enqueueNextDeviceToken, loadPushCfgAsync, routeOf } from "./transports.ts";
import { cityTzOffset, isQuietNow, prayerTimes, type MethodKey, type PrayerKey } from "./prayer.ts";

type ClaimedMessage = {
  id: string;
  notification_id: string;
  user_id: string;
  token: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  attempts: number;
};

type ExpoTicket = {
  status?: "ok" | "error";
  message?: string;
  details?: { error?: string };
};

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const MAX_ATTEMPTS = 5;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ ok: false, error: "worker_environment_missing" }, 503);

  const suppliedSecret = request.headers.get("x-push-secret");
  if (!suppliedSecret) return json({ ok: false, error: "unauthorized" }, 401);

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authorized, error: authError } = await admin.rpc("validate_push_drain_secret", {
    p_secret: suppliedSecret,
  });
  if (authError) return json({ ok: false, error: "secret_validation_unavailable" }, 503);
  if (authorized !== true) return json({ ok: false, error: "unauthorized" }, 401);

  const body = await request.json().catch(() => ({})) as { limit?: unknown };
  const requestedLimit = Number(body.limit ?? 100);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(100, Math.max(1, Math.floor(requestedLimit)))
    : 100;

  const { data: claimed, error: claimError } = await admin.rpc("claim_push_dispatch", {
    p_limit: limit,
  });
  if (claimError) return json({ ok: false, error: "queue_claim_failed" }, 500);

  const rows = (claimed ?? []) as ClaimedMessage[];
  if (rows.length === 0) return json({ ok: true, sent: 0, failed: 0, retried: 0, removed: 0 });

  // تفضيلات المستخدم «أقل من هذا النوع»: نتجاهل إشعارات الأنواع المكتومة (user_state.notif_kinds.muted)
  const mutedIds = new Set<string>();
  try {
    const nids = rows.map((r) => r.notification_id).filter(Boolean);
    const uids = [...new Set(rows.map((r) => r.user_id))];
    const [{ data: notes }, { data: states }] = await Promise.all([
      admin.from("notifications").select("id, kind").in("id", nids),
      admin.from("user_state").select("user_id, value").eq("key", "notif_kinds").in("user_id", uids),
    ]);
    const kindOf = new Map((notes ?? []).map((n: { id: string; kind: string }) => [n.id, n.kind]));
    const mutedBy = new Map((states ?? []).map((s: { user_id: string; value: { muted?: string[] } }) => [s.user_id, new Set(s.value?.muted ?? [])]));
    for (const r of rows) if (mutedBy.get(r.user_id)?.has(kindOf.get(r.notification_id) ?? "")) mutedIds.add(r.id);
  } catch { /* لو التفضيلات مش متاحة نبعت عادي */ }

  // نص عام للمحادثات المقفولة وقفل التطبيق: السيرفر ما يبعتش اسم المرسل ولا نص الرسالة على شاشة القفل.
  const genericIds = new Set<string>();
  try {
    const nids = rows.map((r) => r.notification_id).filter(Boolean);
    const uids = [...new Set(rows.map((r) => r.user_id))];
    const [{ data: notes }, { data: st }] = await Promise.all([
      admin.from("notifications").select("id, kind, actor_id").in("id", nids),
      admin.from("user_state").select("user_id, key, value").in("key", ["chat_conversations", "chat_lock"]).in("user_id", uids),
    ]);
    const info = new Map((notes ?? []).map((n: { id: string; kind: string; actor_id: string | null }) => [n.id, n]));
    const convBy = new Map<string, Record<string, { locked?: boolean }>>();
    const lockBy = new Set<string>();
    for (const x of (st ?? []) as Array<{ user_id: string; key: string; value: any }>) {
      if (x.key === "chat_conversations") convBy.set(x.user_id, x.value?.conversations ?? {});
      else if (x.value?.appLock === true) lockBy.add(x.user_id);
    }
    const MSG_KINDS = new Set(["message", "dm", "chat_message", "chat", "voice_message"]);
    for (const r of rows) {
      const n = info.get(r.notification_id);
      const d = (r.data ?? {}) as { kind?: string; sender_id?: string; squad_id?: string };
      const peer = n?.actor_id ?? d.sender_id ?? null;
      const kind = n?.kind ?? d.kind ?? "";
      const conv = convBy.get(r.user_id) ?? {};
      const peerLocked = !!((peer && conv[peer]?.locked) || (d.squad_id && conv[d.squad_id]?.locked));
      if (peerLocked || (lockBy.has(r.user_id) && (MSG_KINDS.has(kind) || kind === "dm" || kind === "group" || kind === "message_request"))) genericIds.add(r.id);
    }
  } catch { /* لو فشل نكمل بالنص الأصلي */ }

  // وقت الهدوء (قمر يدوي / جدول ليلي / هدوء الصلاة): الإشعار يوصل صامت (قناة wanas-quiet من غير صوت) بدل ما يضيع.
  const silentIds = new Set<string>();
  try {
    const uids = [...new Set(rows.map((r) => r.user_id))];
    const [{ data: ps }, { data: toks }] = await Promise.all([
      admin.from("prayer_settings").select("*").in("user_id", uids),
      admin.from("push_tokens").select("token, quiet_mode, quiet_from, quiet_to").in("token", rows.map((r) => r.token)),
    ]);
    const METHODS: Record<number, MethodKey> = { 5: "egyptian", 3: "mwl", 4: "umm_al_qura", 2: "isna", 1: "karachi", 16: "dubai" };
    const psBy = new Map((ps ?? []).map((x: Record<string, unknown>) => [x.user_id as string, x]));
    const tokBy = new Map((toks ?? []).map((x: Record<string, string>) => [x.token, x]));
    const now = new Date();
    for (const r of rows) {
      const tok = tokBy.get(r.token);
      const cfg = psBy.get(r.user_id) as Record<string, any> | undefined;
      let silent = tok?.quiet_mode === "true";
      if (!silent && tok?.quiet_from && tok?.quiet_to) {
        const parts = new Intl.DateTimeFormat("en-GB", { timeZone: String(cfg?.timezone ?? "Africa/Cairo"), hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
        const n = Number(parts.find((x) => x.type === "hour")?.value) % 24 * 60 + Number(parts.find((x) => x.type === "minute")?.value);
        const mm = (v: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(v); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
        const f = mm(tok.quiet_from), t = mm(tok.quiet_to);
        if (!Number.isNaN(f) && !Number.isNaN(t) && f !== t) silent = f < t ? n >= f && n < t : n >= f || n < t;
      }
      if (!silent && cfg?.enabled) {
        const country = String(cfg.country ?? "مصر");
        const tz = cityTzOffset(country, now);
        const enabled = { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, ...(cfg.prayers ?? {}) } as Record<PrayerKey, boolean>;
        for (const d of [now, new Date(now.getTime() - 86400000)]) {
          const times = prayerTimes(d, Number(cfg.latitude ?? 30.0444), Number(cfg.longitude ?? 31.2357), METHODS[Number(cfg.method)] ?? "egyptian", Number(cfg.asr_madhab) === 1, tz);
          if (isQuietNow(times, enabled, Number(cfg.quiet_minutes ?? 15), now).active) { silent = true; break; }
        }
      }
      if (silent) silentIds.add(r.id);
    }
  } catch { /* لو الحساب فشل نبعت بصوت عادي */ }
  const fcmRows = rows.filter((row) => !mutedIds.has(row.id) && typeof row.token === "string" && row.token.startsWith("fcm:"));
  const valid = rows.filter((row) => !mutedIds.has(row.id) && typeof row.token === "string" && row.token.startsWith("ExponentPushToken["));
  const extRows = rows.filter((row) => !mutedIds.has(row.id) && typeof row.token === "string" && routeOf(row.token) !== null);
  const malformed = rows.filter((row) => !valid.includes(row) && !fcmRows.includes(row) && !extRows.includes(row));
  let failed = 0;
  let retried = 0;
  let removed = 0;
  let sent = 0;
  let persistenceErrors = 0;

  for (const row of malformed) {
    const { error } = await admin.from("push_dispatch").update({
      status: "failed",
      last_error: mutedIds.has(row.id) ? "muted_kind" : "invalid_token_format",
      claimed_at: null,
    }).eq("id", row.id);
    if (error) {
      persistenceErrors++;
      console.error("push_dispatch_state_update_failed", row.id, error.message);
    } else {
      failed++;
    }
  }

  const fcm = await drainFcmRows(admin, fcmRows, genericIds, silentIds);
  sent += fcm.sent; failed += fcm.failed; retried += fcm.retried; removed += fcm.removed; persistenceErrors += fcm.errors;

  const pushCfg = await loadPushCfgAsync(admin);
  for (const provider of ["fcmb", "fcmc", "onesignal", "pushy", "ntfy"]) {
    const group = extRows.filter((row) => routeOf(row.token) === provider);
    if (group.length === 0) continue;
    const res = await drainExtendedRows(admin, group, genericIds, silentIds, pushCfg);
    sent += res.sent; failed += res.failed; retried += res.retried; removed += res.removed; persistenceErrors += res.errors;
  }

  if (valid.length === 0) {
    return json({ ok: persistenceErrors === 0, sent, failed, retried, removed, persistenceErrors }, persistenceErrors ? 500 : 200);
  }

  let tickets: ExpoTicket[];
  try {
    const response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Accept-Encoding": "gzip, deflate",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(valid.map((row) => ({
        to: row.token,
        title: genericIds.has(row.id) ? "ونس" : row.title,
        body: genericIds.has(row.id) ? "عندك رسالة جديدة" : row.body,
        sound: silentIds.has(row.id) ? null : "default",
        priority: silentIds.has(row.id) ? "normal" : "high",
        channelId: silentIds.has(row.id) ? "wanas-quiet" : "wanas",
        data: genericIds.has(row.id) ? { notification_id: row.notification_id, kind: "message" } : (row.data ?? {}),
      }))),
    });
    const payload = await response.json().catch(() => ({})) as { data?: ExpoTicket[] };
    if (!response.ok) throw new Error(`expo_http_${response.status}`);
    tickets = Array.isArray(payload.data) ? payload.data : [];
  } catch (error) {
    const message = error instanceof Error ? error.message : "expo_network_error";
    for (const row of valid) {
      const retry = row.attempts < MAX_ATTEMPTS;
      const { error: updateError } = await admin.from("push_dispatch").update({
        status: retry ? "pending" : "failed",
        last_error: message.slice(0, 300),
        claimed_at: null,
      }).eq("id", row.id);
      if (updateError) {
        persistenceErrors++;
        console.error("push_dispatch_state_update_failed", row.id, updateError.message);
      } else if (retry) retried++;
      else failed++;
    }
    return json({ ok: persistenceErrors === 0, sent, failed, retried, removed, persistenceErrors }, persistenceErrors ? 500 : 200);
  }

  for (let index = 0; index < valid.length; index++) {
    const row = valid[index];
    const ticket = tickets[index];
    if (ticket?.status === "ok") {
      const { error } = await admin.from("push_dispatch").update({
        status: "sent",
        sent_at: new Date().toISOString(),
        last_error: null,
        claimed_at: null,
      }).eq("id", row.id);
      if (error) {
        failed++;
        persistenceErrors++;
        console.error("push_dispatch_state_update_failed", row.id, error.message);
      }
      else sent++;
      continue;
    }

    const code = ticket?.details?.error ?? ticket?.message ?? "missing_expo_ticket";
    if (code === "DeviceNotRegistered" || code === "InvalidCredentials") {
      const { error: deleteError } = await admin.from("push_tokens").delete().eq("token", row.token);
      if (deleteError) {
        persistenceErrors++;
        console.error("push_token_cleanup_failed", row.id, deleteError.message);
      } else {
        removed++;
        await enqueueNextDeviceToken(admin, row);
      }
    }
    const retryable = !["DeviceNotRegistered", "InvalidCredentials", "MessageTooBig", "MessageRateExceeded"].includes(code);
    const retry = retryable && row.attempts < MAX_ATTEMPTS;
    const { error: updateError } = await admin.from("push_dispatch").update({
      status: retry ? "pending" : "failed",
      last_error: String(code).slice(0, 300),
      claimed_at: null,
    }).eq("id", row.id);
    if (updateError) {
      persistenceErrors++;
      console.error("push_dispatch_state_update_failed", row.id, updateError.message);
    } else if (retry) retried++;
    else failed++;
  }

  return json({ ok: persistenceErrors === 0, sent, failed, retried, removed, persistenceErrors }, persistenceErrors ? 500 : 200);
});
