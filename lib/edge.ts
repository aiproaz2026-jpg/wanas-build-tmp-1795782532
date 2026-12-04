/**
 * راوتر دوال السيرفر (بدون أي واجهة): أي نداء على /functions/v1/<اسم> بيجرّب هوستات الدوال بالترتيب
 * اللي بيرجّعه فاحص الصحة، وSupabase دايمًا آخر محاولة. التحويل بيحصل بس لما الشبكة تفشل أو انتهى الوقت أو السيرفر رجّع 5xx
 * (أو 404 من هوست بديل لأن الدالة ممكن مش موجودة عنده). ردود 4xx (401، 429...) هي رد حقيقي وبترجع زي ما هي.
 */
const HC_URL = process.env.EXPO_PUBLIC_HC_URL ?? "https://wanas-hc.wanas-cap.workers.dev";
const BUILTIN: Record<string, string> = {
  cloudflare: "https://wanas-proof.wanas-cap.workers.dev",
  vercel: "https://wanas-proof-wanas7.vercel.app",
  convex: "https://avid-trout-654.convex.site",
  render: "https://wanas-proof-host.onrender.com",
  "appwrite-fra": "https://wanas-proof.fra.appwrite.run",
  "appwrite-nyc": "https://wanas-proof-2.nyc.appwrite.run",
  railway: "",
};
const BUILTIN_ORDER = ["cloudflare", "vercel", "convex", "render", "appwrite-fra", "appwrite-nyc", "railway"];
/** دوال مش آمنة تتنفّذ مرتين: هوست واحد، وإعادة على اللي بعده بس بعد انتهاء الوقت. */
const NON_IDEMPOTENT = new Set(["ai-job-worker", "notify-email", "push-drain"]);
/** دوال بتلمس تخزين/رسايل/حصص بحالة: تفضل على Supabase مباشرة (ليها بوابات failover خاصة بيها على السيرفر). */
const DIRECT = new Set(["msg-gw", "media-sign", "media-sign-extra", "storage-quota", "account-export", "archive-read", "rt-token", "rt-publish"]);
const LONG = /translate|ai-chat/;
const BAD_MS = 60_000;
const MAX_HOSTS = 3;

type Host = { id: string; url: string };
let hosts: Host[] = BUILTIN_ORDER.filter((id) => BUILTIN[id]).map((id) => ({ id, url: BUILTIN[id] }));
let lastStatusAt = 0;
let statusBusy = false;
const badUntil = new Map<string, number>();
let logQ: { host: string; fn: string; status: number; ms: number; err?: string }[] = [];
let lastLogAt = 0;

async function loadStatus(base: typeof fetch) {
  if (!HC_URL || statusBusy || Date.now() - lastStatusAt < 5 * 60_000) return;
  statusBusy = true;
  lastStatusAt = Date.now();
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 3000);
    const res = await base(`${HC_URL}/status`, { signal: ctl.signal });
    clearTimeout(t);
    if (!res.ok) return;
    const j = (await res.json()) as { order?: string[]; hosts?: Record<string, { url?: string; ok?: boolean }> };
    const out: Host[] = [];
    for (const id of j.order ?? []) {
      const url = (j.hosts?.[id]?.url || BUILTIN[id] || "").replace(/\/+$/, "");
      if (url) out.push({ id, url });
    }
    if (out.length) hosts = out;
  } catch { /* نفضل على آخر ترتيب معروف */ } finally { statusBusy = false; }
}

function pushLog(e: { host: string; fn: string; status: number; ms: number; err?: string }, anon: string, base: typeof fetch) {
  if (e.status === 0 || e.status >= 500 || e.ms > 5000) logQ.push(e);
  if (!HC_URL || !logQ.length || Date.now() - lastLogAt < 60_000) return;
  lastLogAt = Date.now();
  const events = logQ.splice(0, 20);
  logQ = [];
  void base(`${HC_URL}/log`, { method: "POST", headers: { apikey: anon, "content-type": "application/json" }, body: JSON.stringify({ events }) }).catch(() => undefined);
}

export function withFnRouter(base: typeof fetch, supabaseUrl: string, anon: string): typeof fetch {
  const prefix = `${supabaseUrl}/functions/v1/`;
  return (async (input: any, init?: any) => {
    const url: string = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url ?? String(input);
    if (!url.startsWith(prefix) || typeof input !== "string" && !(input instanceof URL)) return base(input, init);
    const tail = url.slice(prefix.length);
    const fn = tail.split(/[/?#]/)[0];
    if (DIRECT.has(fn)) return base(input, init);
    void loadStatus(base);
    const now = Date.now();
    const idem = !NON_IDEMPOTENT.has(fn);
    const timeoutMs = LONG.test(fn) ? 20_000 : 8_000;
    const candidates = hosts.filter((h) => (badUntil.get(h.id) ?? 0) < now).slice(0, idem ? MAX_HOSTS : 1);
    const callerSignal: AbortSignal | undefined = init?.signal;
    for (let i = 0; i < candidates.length; i++) {
      const h = candidates[i];
      const t0 = Date.now();
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      const onAbort = () => ctl.abort();
      callerSignal?.addEventListener?.("abort", onAbort);
      try {
        const res = await base(`${h.url}/functions/v1/${tail}`, { ...init, signal: ctl.signal });
        if (res.status >= 500 || res.status === 404) throw Object.assign(new Error("host " + res.status), { status: res.status });
        return res;
      } catch (e) {
        if (callerSignal?.aborted) throw e;
        const status = (e as { status?: number }).status ?? 0;
        badUntil.set(h.id, Date.now() + BAD_MS);
        pushLog({ host: h.id, fn, status, ms: Date.now() - t0, err: String((e as Error)?.message ?? e).slice(0, 80) }, anon, base);
        // دوال مش idempotent: نكمل على الهوست التاني بس لو الفشل timeout، مش لو السيرفر رد
        if (!idem && status !== 0) break;
      } finally {
        clearTimeout(timer);
        callerSignal?.removeEventListener?.("abort", onAbort);
      }
    }
    return base(input, init); // Supabase دايمًا آخر محاولة
  }) as typeof fetch;
}

/** للاختبار: تعطيل هوست لمدة (ثواني) عشان نثبت إن التطبيق بيكمل. */
export function __markHostBad(id: string, seconds = 60) { badUntil.set(id, Date.now() + seconds * 1000); }
export const __hostsForTest = () => hosts.map((h) => h.id);
