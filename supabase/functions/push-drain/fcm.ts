import { getAccessToken, parseServiceAccount, sendFcm } from "./fcm-core.ts";
import { enqueueNextDeviceToken } from "./transports.ts";

type Row = { id: string; token: string; title: string; body: string; data: Record<string, unknown> | null; attempts: number };
const MAX_ATTEMPTS = 5;

/** Sends claimed push_dispatch rows whose token starts with "fcm:" and records the outcome. */
export async function drainFcmRows(
  admin: any, rows: Row[], genericIds: Set<string>, silentIds: Set<string>,
): Promise<{ sent: number; failed: number; retried: number; removed: number; errors: number }> {
  const r = { sent: 0, failed: 0, retried: 0, removed: 0, errors: 0 };
  if (rows.length === 0) return r;
  const mark = async (id: string, patch: Record<string, unknown>) => {
    const { error } = await admin.from("push_dispatch").update({ ...patch, claimed_at: null }).eq("id", id);
    if (error) { r.errors++; console.error("push_dispatch_state_update_failed", id, error.message); return false; }
    return true;
  };
  let sa, access: string;
  try {
    sa = parseServiceAccount(Deno.env.get("FCM_SERVICE_ACCOUNT"));
    access = await getAccessToken(sa);
  } catch (e) {
    const msg = (e instanceof Error ? e.message : "fcm_auth_failed").slice(0, 300);
    for (const row of rows) {
      const retry = row.attempts < MAX_ATTEMPTS;
      if (await mark(row.id, { status: retry ? "pending" : "failed", last_error: msg })) retry ? r.retried++ : r.failed++;
    }
    return r;
  }
  const projectId = Deno.env.get("FCM_PROJECT_ID") ?? sa.project_id ?? "wanas-push-2026";
  for (const row of rows) {
    const generic = genericIds.has(row.id);
    const res = await sendFcm(projectId, access, {
      token: row.token.slice(4),
      title: generic ? "ونس" : row.title,
      body: generic ? "عندك رسالة جديدة" : row.body,
      data: generic ? { notification_id: (row.data as any)?.notification_id, kind: "message" } : row.data,
      silent: silentIds.has(row.id),
    }).catch((e) => ({ ok: false as const, code: String(e?.message ?? "fcm_network").slice(0, 100), invalidToken: false, retryable: true }));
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
