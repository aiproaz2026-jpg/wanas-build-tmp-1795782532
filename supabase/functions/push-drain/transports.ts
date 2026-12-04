// Extra push transports for WANAS: FCM projects B/C, OneSignal, Pushy, ntfy.
// All providers are free tiers with no card. Config comes from the single
// PUSH_CFG secret (JSON) with legacy per-var fallback.
import { getAccessToken, parseServiceAccount, sendFcm } from "./fcm-core.ts";

const MAX_ATTEMPTS = 5;

export type PushCfg = {
  fcm_b_sa?: string;
  fcm_b_project?: string;
  fcm_c_sa?: string;
  fcm_c_project?: string;
  onesignal_app_id?: string;
  onesignal_rest_key?: string;
  pushy_api_key?: string;
  ntfy_base?: string;
  ntfy_token?: string;
};

export function loadPushCfg(): PushCfg {
  const raw = Deno.env.get("PUSH_CFG");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

// Config lives either in the PUSH_CFG secret (when there is room) or in the
// RLS-locked public.push_config row (service role only). DB wins when env is empty.
let cfgCache: PushCfg | null = null;
export async function loadPushCfgAsync(admin: any): Promise<PushCfg> {
  const envCfg = loadPushCfg();
  if (envCfg && Object.keys(envCfg).length > 0) return envCfg;
  if (cfgCache) return cfgCache;
  try {
    const { data } = await admin.from("push_config").select("value").eq("id", "push_cfg").maybeSingle();
    cfgCache = (data?.value ?? {}) as PushCfg;
  } catch {
    cfgCache = {};
  }
  return cfgCache ?? {};
}

// Provider routing by token prefix. Unknown prefixes go nowhere.
export function routeOf(token: string): string | null {
  if (token.startsWith("fcmb:")) return "fcmb";
  if (token.startsWith("fcmc:")) return "fcmc";
  if (token.startsWith("onesignal:")) return "onesignal";
  if (token.startsWith("pushy:")) return "pushy";
  if (token.startsWith("ntfy:")) return "ntfy";
  return null;
}

export function stripPrefix(token: string): string {
  const i = token.indexOf(":");
  return i >= 0 ? token.slice(i + 1) : token;
}

type DrainResult = { sent: number; failed: number; retried: number; removed: number; errors: number };

function emptyResult(): DrainResult {
  return { sent: 0, failed: 0, retried: 0, removed: 0, errors: 0 };
}

type SendOutcome = { ok: boolean; code: string; invalidToken: boolean; retryable: boolean };

// After a token dies for good, queue the same notification to the device's
// next-best token so delivery fails over instead of being lost.
const NEXT_PRIORITY: Array<(t: string) => boolean> = [
  (t) => t.startsWith("fcm:"),
  (t) => t.startsWith("fcmb:"),
  (t) => t.startsWith("fcmc:"),
  (t) => t.startsWith("onesignal:"),
  (t) => t.startsWith("pushy:"),
  (t) => t.startsWith("ntfy:"),
  (t) => t.startsWith("ExponentPushToken["),
];
function priorityOf(token: string): number {
  const i = NEXT_PRIORITY.findIndex((f) => f(token));
  return i === -1 ? 99 : i;
}

export function hasRoute(token: string): boolean {
  return token.startsWith("fcm:") || token.startsWith("ExponentPushToken[") || routeOf(token) !== null;
}

export async function enqueueNextDeviceToken(admin: any, row: any): Promise<boolean> {
  try {
    const { data: tok } = await admin.from("push_tokens").select("device_id").eq("token", row.token).maybeSingle();
    const deviceId = tok?.device_id;
    if (!deviceId) return false;
    const { data: toks } = await admin.from("push_tokens").select("token").eq("device_id", deviceId);
    const candidates = (toks ?? [])
      .map((t: any) => t.token as string)
      .filter((t: string) => t && t !== row.token && hasRoute(t))
      .sort((a: string, b: string) => priorityOf(a) - priorityOf(b));
    const next = candidates[0];
    if (!next) return false;
    const { data: existing } = await admin
      .from("push_dispatch")
      .select("id")
      .eq("notification_id", row.notification_id)
      .eq("token", next)
      .in("status", ["pending", "sent"])
      .limit(1);
    if (existing && existing.length > 0) return false;
    const { error } = await admin.from("push_dispatch").insert({
      notification_id: row.notification_id,
      user_id: row.user_id,
      token: next,
      title: row.title,
      body: row.body,
      data: row.data ?? {},
      status: "pending",
      attempts: 0,
    });
    if (error) {
      console.error("push_failover_enqueue_failed", row.id, error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error("push_failover_enqueue_error", row.id, String(e));
    return false;
  }
}

function cfgOrEnv(cfgVal: string | undefined, envName: string): string {
  return cfgVal ?? Deno.env.get(envName) ?? "";
}

async function sendOneSignal(cfg: PushCfg, input: any): Promise<SendOutcome> {
  const appId = cfgOrEnv(cfg.onesignal_app_id, "ONESIGNAL_APP_ID");
  const apiKey = cfgOrEnv(cfg.onesignal_rest_key, "ONESIGNAL_REST_API_KEY");
  if (!appId || !apiKey) return { ok: false, code: "onesignal_not_configured", invalidToken: false, retryable: true };
  const res = await fetch("https://api.onesignal.com/notifications?c=push", {
    method: "POST",
    headers: { Authorization: `Key ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      app_id: appId,
      include_subscription_ids: [input.token],
      headings: { en: input.title },
      contents: { en: input.body },
      data: input.data ?? {},
      android_channel_id: input.silent ? "wanas-quiet" : "wanas",
      ...(input.silent ? {} : { android_sound: "default" }),
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && (body?.id || body?.recipients !== undefined)) return { ok: true, code: "ok", invalidToken: false, retryable: false };
  const errs = JSON.stringify(body?.errors ?? body ?? {}).slice(0, 200);
  return {
    ok: false,
    code: `onesignal_${res.status}_${errs}`,
    invalidToken: res.status === 400 && /not a valid|no subscribers|invalid/i.test(errs),
    retryable: res.status >= 500 || res.status === 429,
  };
}

async function sendPushy(cfg: PushCfg, input: any): Promise<SendOutcome> {
  const apiKey = cfgOrEnv(cfg.pushy_api_key, "PUSHY_API_KEY");
  if (!apiKey) return { ok: false, code: "pushy_not_configured", invalidToken: false, retryable: true };
  const res = await fetch(`https://api.pushy.me/push?api_key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      to: input.token,
      data: { title: input.title, body: input.body, ...(input.data ?? {}) },
      notification: { title: input.title, body: input.body, ...(input.silent ? {} : { sound: "default" }) },
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body?.success === true) return { ok: true, code: "ok", invalidToken: false, retryable: false };
  const errs = JSON.stringify(body ?? {}).slice(0, 200);
  return {
    ok: false,
    code: `pushy_${res.status}_${errs}`,
    invalidToken: res.status === 400 || res.status === 404,
    retryable: res.status >= 500 || res.status === 429,
  };
}

async function sendNtfy(cfg: PushCfg, input: any): Promise<SendOutcome> {
  const base = (cfg.ntfy_base ?? Deno.env.get("NTFY_BASE") ?? "https://ntfy.sh").replace(/\/$/, "");
  const auth = cfgOrEnv(cfg.ntfy_token, "NTFY_TOKEN");
  const res = await fetch(`${base}/${encodeURIComponent(input.token)}`, {
    method: "POST",
    headers: {
      Title: input.title,
      Priority: input.silent ? "2" : "4",
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
    },
    body: input.body,
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body?.id) return { ok: true, code: "ok", invalidToken: false, retryable: false };
  return {
    ok: false,
    code: `ntfy_${res.status}_${JSON.stringify(body).slice(0, 150)}`,
    invalidToken: res.status === 404,
    retryable: res.status >= 500 || res.status === 429,
  };
}

async function makeFcmSender(cfg: PushCfg, which: "b" | "c"): Promise<(input: any) => Promise<SendOutcome>> {
  const saRaw = (which === "b" ? cfg.fcm_b_sa : cfg.fcm_c_sa) ?? Deno.env.get(which === "b" ? "FCM_SERVICE_ACCOUNT_2" : "FCM_SERVICE_ACCOUNT_3") ?? "";
  const project = (which === "b" ? cfg.fcm_b_project : cfg.fcm_c_project) ?? Deno.env.get(which === "b" ? "FCM_PROJECT_ID_2" : "FCM_PROJECT_ID_3") ?? "";
  if (!saRaw) throw new Error(`fcm_${which}_secret_missing`);
  const sa = parseServiceAccount(saRaw);
  const access = await getAccessToken(sa);
  const projectId = project || sa.project_id || "";
  if (!projectId) throw new Error(`fcm_${which}_project_missing`);
  return (input: any) => sendFcm(projectId, access, input);
}

// Drains rows for one extended provider (fcmb/fcmc/onesignal/pushy/ntfy).
export async function drainExtendedRows(admin: any, rows: any[], genericIds: Set<string>, silentIds: Set<string>, cfg: PushCfg): Promise<DrainResult> {
  const r = emptyResult();
  if (rows.length === 0) return r;
  const mark = async (id: string, patch: any) => {
    const { error } = await admin.from("push_dispatch").update({ ...patch, claimed_at: null }).eq("id", id);
    if (error) {
      r.errors++;
      console.error("push_dispatch_state_update_failed", id, error.message);
      return false;
    }
    return true;
  };
  const provider = routeOf(rows[0].token);
  let send: (input: any) => Promise<SendOutcome>;
  try {
    if (provider === "fcmb") send = await makeFcmSender(cfg, "b");
    else if (provider === "fcmc") send = await makeFcmSender(cfg, "c");
    else if (provider === "onesignal") {
      if (!cfgOrEnv(cfg.onesignal_app_id, "ONESIGNAL_APP_ID") || !cfgOrEnv(cfg.onesignal_rest_key, "ONESIGNAL_REST_API_KEY")) throw new Error("onesignal_not_configured");
      send = (i) => sendOneSignal(cfg, i);
    } else if (provider === "pushy") {
      if (!cfgOrEnv(cfg.pushy_api_key, "PUSHY_API_KEY")) throw new Error("pushy_not_configured");
      send = (i) => sendPushy(cfg, i);
    } else if (provider === "ntfy") send = (i) => sendNtfy(cfg, i);
    else throw new Error("unknown_provider");
  } catch (e) {
    const msg = (e instanceof Error ? e.message : "transport_setup_failed").slice(0, 300);
    for (const row of rows) {
      const retry = row.attempts < MAX_ATTEMPTS;
      if (await mark(row.id, { status: retry ? "pending" : "failed", last_error: msg })) retry ? r.retried++ : r.failed++;
    }
    return r;
  }
  for (const row of rows) {
    const generic = genericIds.has(row.id);
    const res = await send({
      token: stripPrefix(row.token),
      title: generic ? "ونس" : row.title,
      body: generic ? "عندك رسالة جديدة" : row.body,
      data: generic ? { notification_id: row.data?.notification_id, kind: "message" } : row.data,
      silent: silentIds.has(row.id),
    }).catch((e: any) => ({ ok: false, code: String(e?.message ?? "network_error").slice(0, 100), invalidToken: false, retryable: true }));
    if (res.ok) {
      if (await mark(row.id, { status: "sent", sent_at: new Date().toISOString(), last_error: null })) r.sent++;
      continue;
    }
    if (res.invalidToken) {
      const { error } = await admin.from("push_tokens").delete().eq("token", row.token);
      if (error) r.errors++;
      else {
        r.removed++;
        await enqueueNextDeviceToken(admin, row);
      }
    }
    const retry = res.retryable && row.attempts < MAX_ATTEMPTS;
    if (await mark(row.id, { status: retry ? "pending" : "failed", last_error: res.code.slice(0, 300) })) retry ? r.retried++ : r.failed++;
  }
  return r;
}
