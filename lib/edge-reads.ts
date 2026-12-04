// lib/edge-reads.ts  (NEW FILE, no UI change). Wrap the fetch passed to createClient in lib/supabase.ts:
//   global: { fetch: withEdgeReads(withRefreshGuard((...a) => fetch(...a)), supabaseUrl) }
// Only GET/HEAD to /rest/v1/ go through the edge Worker. Writes, auth, storage, realtime, functions stay direct.
// Any edge failure falls back to the normal direct Supabase call, so the app never depends on the Worker.
const EDGE = process.env.EXPO_PUBLIC_EDGE_URL ?? "https://wanas-edge.wanas-cap.workers.dev"; // empty string = feature off
let lastWriteAt = 0, downUntil = 0, fails = 0;

export function withEdgeReads(base: typeof fetch, supabaseUrl: string): typeof fetch {
  const restPrefix = supabaseUrl + "/rest/v1/";
  return (async (input: any, init?: any) => {
    const url = typeof input === "string" ? input : input?.url ?? String(input);
    const method = String(init?.method ?? (typeof input !== "string" ? input?.method : "GET") ?? "GET").toUpperCase();
    if (!url.startsWith(restPrefix)) return base(input, init);
    if (method !== "GET" && method !== "HEAD") { lastWriteAt = Date.now(); return base(input, init); }
    const now = Date.now();
    if (!EDGE || now < downUntil || now - lastWriteAt < 8000) return base(input, init); // read-your-writes + breaker
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 3500);
      const res = await base(EDGE + url.slice(supabaseUrl.length), { ...init, signal: ctl.signal });
      clearTimeout(t);
      if (res.status >= 500 && !res.headers.get("x-wanas-src")?.startsWith("main")) throw new Error("edge " + res.status);
      fails = 0; return res;
    } catch {
      if (++fails >= 3) { downUntil = Date.now() + 60_000; fails = 0; }
      return base(input, init); // automatic failover straight to main Supabase
    }
  }) as typeof fetch;
}
