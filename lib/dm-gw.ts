/**
 * بوابة الرسايل (msg-gw): الرسايل الجديدة بتتخزّن على الشاردز. الكلاينت بيبعت/يعدّل/يقرا عن طريقها.
 * مفيش fallback للإدخال في الجدول القديم (قرار الداتابيز). القراءة بتدمج الجديد مع القديم.
 */
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase";

export type GwError = { message: string; code?: string };
type GwRes<T> = { data: T | null; error: GwError | null };
export type GwMessage = {
  id: string; sender_id: string; recipient_id: string; body: string | null; media_type: string | null; media_url: string | null;
  reply_to: string | null; disappear_after: string | null; viewed_once: boolean | null; reaction: string | null; pinned: boolean | null;
  pinned_at: string | null; created_at: string; delivered_at: string | null; read_at: string | null; played_at: string | null;
  viewed_at: string | null; view_seconds: number | null; edited_at: string | null; deleted_at: string | null;
  unlock_at?: string | null;
};
export type GwConv = { peer: string; last_at: string; last_preview: string | null; last_sender: string | null; unread: number };

const ERR_TEXT: Record<string, string> = {
  blocked: "blocked", account_banned: "account_banned", unauthorized: "unauthorized", not_found: "not_found", storage_unavailable: "storage_unavailable",
};

async function token(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? "";
}

async function call<T>(body: Record<string, unknown>, timeoutMs = 15000): Promise<GwRes<T>> {
  try {
    const jwt = await token();
    if (!jwt) return { data: null, error: { message: "unauthorized", code: "unauthorized" } };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${SUPABASE_URL}/functions/v1/msg-gw`, {
        method: "POST",
        headers: { authorization: `Bearer ${jwt}`, apikey: SUPABASE_ANON_KEY, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
    } finally { clearTimeout(timer); }
    const j = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & Record<string, unknown>) | null;
    if (!j || !j.ok) {
      const code = j?.error ?? (res.status >= 500 ? "storage_unavailable" : "bad_response");
      return { data: null, error: { message: ERR_TEXT[code] ?? String(code), code: String(code) } };
    }
    return { data: j as unknown as T, error: null };
  } catch (e) {
    return { data: null, error: { message: "network request failed", code: "network" } };
  }
}

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const newClientId = () => {
  const h = "0123456789abcdef";
  let s = "";
  for (let i = 0; i < 32; i++) s += h[Math.floor(Math.random() * 16)];
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-a${s.slice(17, 20)}-${s.slice(20, 32)}`;
};

export type SendInput = {
  recipient_id?: string; to?: string; body?: string | null; media_type?: string | null; media_url?: string | null;
  reply_to?: string | null; disappear_after?: string | null; viewed_once?: boolean | null; client_id?: string;
  sender_id?: string; [k: string]: unknown;
};

/** نفس شكل supabase insert: {error}. client_id ثابت لكل محاولة عشان إعادة الإرسال ماتكرّرش الرسالة. */
export async function sendDm(input: SendInput): Promise<GwRes<{ message: GwMessage; held?: boolean; duplicate?: boolean }>> {
  const to = input.to ?? input.recipient_id;
  if (!to) return { data: null, error: { message: "bad_to" } };
  const cid = input.client_id && uuidRe.test(input.client_id) ? input.client_id : newClientId();
  const payload: Record<string, unknown> = { op: "send", to, client_id: cid };
  for (const k of ["body", "media_type", "media_url", "reply_to", "disappear_after", "viewed_once", "view_seconds"] as const) {
    const v = input[k];
    if (v !== undefined && v !== null && v !== "") payload[k] = v;
  }
  let r = await call<{ message: GwMessage; held?: boolean; duplicate?: boolean }>(payload);
  // محاولة تانية بنفس client_id لو الشبكة وقعت (آمنة: السيرفر بيتجاهل التكرار)
  if (r.error && (r.error.code === "network" || r.error.code === "storage_unavailable")) {
    await new Promise((res) => setTimeout(res, 1200));
    r = await call(payload);
  }
  return r;
}

export async function sendDmMany(rows: SendInput[]): Promise<{ error: GwError | null; failed: number }> {
  let failed = 0; let last: GwError | null = null;
  for (const row of rows) {
    const { error } = await sendDm(row);
    if (error) { failed += 1; last = error; }
  }
  return { error: failed ? last : null, failed };
}

export async function listDms(peer: string, opts: { before?: string; limit?: number } = {}): Promise<GwRes<{ messages: GwMessage[]; has_more: boolean }>> {
  return call({ op: "list", peer, before: opts.before, limit: opts.limit ?? 100 });
}

export async function updateDm(id: string, peer: string, patch: Record<string, unknown>): Promise<GwRes<unknown>> {
  return call({ op: "update", id, peer, patch });
}
export async function receiptsDm(peer: string, r: { read_upto?: string; delivered_upto?: string; played_id?: string; viewed_id?: string }): Promise<GwRes<{ updated: number }>> {
  return call({ op: "receipts", peer, ...r });
}
export async function deleteDm(id: string, peer: string): Promise<GwRes<unknown>> {
  return call({ op: "delete", id, peer });
}
export async function convsDm(): Promise<GwRes<{ convs: GwConv[] }>> {
  return call({ op: "convs" });
}
export async function mediaDms(peer: string, limit = 200): Promise<GwRes<{ messages: GwMessage[] }>> {
  return call({ op: "media", peer, limit });
}
export async function searchDms(peer: string, q: string, limit = 100): Promise<GwRes<{ messages: GwMessage[] }>> {
  return call({ op: "search", peer, q, limit });
}
export async function getDms(ids: string[]): Promise<GwRes<{ messages: GwMessage[] }>> {
  if (!ids.length) return { data: { messages: [] }, error: null };
  return call({ op: "get", ids });
}

/** دمج رسايل قديمة (من main) مع جديدة (من الشاردز): ترتيب بالأحدث أولًا، وإزالة التكرار بالـid. */
export function mergeDms<T extends { id: string; created_at: string }>(a: T[], b: T[]): T[] {
  const map = new Map<string, T>();
  for (const m of a) map.set(m.id, m);
  for (const m of b) map.set(m.id, { ...(map.get(m.id) ?? {}), ...m });
  return [...map.values()].sort((x, y) => (x.created_at < y.created_at ? 1 : x.created_at > y.created_at ? -1 : x.id < y.id ? 1 : -1));
}

type MainClient = typeof supabase;
/** تعديل رسالة: الأول البوابة (الجديدة)، ولو مش موجودة هناك يبقى رسالة قديمة فنعدّلها في الجدول القديم. */
export async function dmUpdate(id: string, peer: string, patch: Record<string, unknown>, me?: string): Promise<{ error: GwError | null }> {
  const r = await updateDm(id, peer, patch);
  if (!r.error) return { error: null };
  if (r.error.code !== "not_found") return { error: r.error };
  let q = (supabase as MainClient).from("direct_messages").update(patch).eq("id", id);
  if (me && "body" in patch) q = q.eq("sender_id", me);
  const { error } = await q;
  return { error: error ? { message: error.message } : null };
}

export async function dmDelete(id: string, peer: string, me: string): Promise<{ error: GwError | null }> {
  const r = await deleteDm(id, peer);
  if (!r.error) return { error: null };
  if (r.error.code !== "not_found") return { error: r.error };
  const { data, error } = await supabase.from("direct_messages").delete().eq("id", id).eq("sender_id", me).select("id");
  if (error || !data?.length) return { error: { message: error?.message ?? "no_permission" } };
  return { error: null };
}

/** «اتشافت مرة واحدة»: لازم ندّعي الرسالة مرة واحدة بس. بيرجّع claimed=true لو إحنا اللي فتحناها. */
export async function dmClaimViewed(id: string, peer: string, viewedAt: string): Promise<{ claimed: boolean; error: GwError | null }> {
  const r = await updateDm(id, peer, { viewed_at: viewedAt });
  if (!r.error) return { claimed: true, error: null };
  if (r.error.code !== "not_found") return { claimed: false, error: r.error };
  const { data, error } = await supabase.from("direct_messages").update({ viewed_at: viewedAt }).eq("id", id).is("viewed_at", null).select("id");
  if (error) return { claimed: false, error: { message: error.message } };
  return { claimed: !!data?.length, error: null };
}

/** نسخة كاملة من رسايل المخزن الجديد (صفحات من 10 محادثات). */
export async function exportDms(maxPages = 50): Promise<GwMessage[]> {
  const out: GwMessage[] = [];
  let offset: number | null = 0;
  for (let i = 0; i < maxPages && offset !== null; i++) {
    const r: GwRes<{ messages?: GwMessage[]; rows?: GwMessage[]; next_offset: number | null }> = await call({ op: "export", offset }, 30000);
    if (r.error || !r.data) break;
    out.push(...(r.data.messages ?? r.data.rows ?? []));
    offset = r.data.next_offset ?? null;
  }
  return out;
}

/** صفحة أقدم من الأرشيف (archive-read): الصفوف اللي اتنقلت برا الجدول الأساسي. بترجع بس رسايل المحادثة دي. */
export async function archiveOlderDms(peer: string, me: string, before: string, limit = 50): Promise<GwMessage[]> {
  try {
    const jwt = await token();
    if (!jwt) return [];
    const res = await fetch(`${SUPABASE_URL}/functions/v1/archive-read`, {
      method: "POST",
      headers: { authorization: `Bearer ${jwt}`, apikey: SUPABASE_ANON_KEY, "content-type": "application/json" },
      body: JSON.stringify({ table: "direct_messages", before, limit: 100 }),
    });
    const j = (await res.json().catch(() => null)) as { ok?: boolean; rows?: GwMessage[] } | null;
    if (!j?.ok || !Array.isArray(j.rows)) return [];
    return j.rows
      .filter((r) => (r.sender_id === me && r.recipient_id === peer) || (r.sender_id === peer && r.recipient_id === me))
      .slice(0, limit);
  } catch { return []; }
}
