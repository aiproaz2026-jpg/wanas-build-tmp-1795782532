import { calls, setClaimed } from "./mod_scan_fn_stub.ts";
Deno.env.set("SUPABASE_URL", "http://x"); Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "k");
Deno.env.set("CLOUDFLARE_ACCOUNT_ID", "acc"); Deno.env.set("CLOUDFLARE_AUTH_TOKEN", "tok"); Deno.env.set("GEMINI_API_KEY", "g");
let handler: (r: Request) => Promise<Response> = async () => new Response();
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: any) => { handler = h; };
// scenario switch for the mocked network
let cf: Record<string, string> = {}; let gem = '{"category":"safe","score":0.9}';
globalThis.fetch = ((u: string | URL | Request) => {
  const s = String(u);
  if (s.includes("api.cloudflare.com")) { const m = s.includes("llama-4") ? "a" : "b"; return Promise.resolve(new Response(JSON.stringify({ result: { response: cf[m] } }), { status: cf[m] === "ERR" ? 500 : 200 })); }
  if (s.includes("generativelanguage")) return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: gem }] } }] })));
  return Promise.resolve(new Response("", { status: 404 }));
}) as typeof fetch;
await import("../supabase/functions/mod-scan/index.ts");
let f = 0; const ok = (n: string, c: boolean, x = "") => { console.log((c ? "PASS " : "FAIL ") + n, c ? "" : x); if (!c) f++; };
const call = (secret: string | null, body: unknown = {}) => handler(new Request("http://x", { method: "POST", headers: secret ? { "x-push-secret": secret } : {}, body: JSON.stringify(body) }));
const verdict = () => calls.find((c) => c.name === "mod_apply_verdict")?.args;
ok("no secret 401", (await call(null)).status === 401);
ok("bad secret 401", (await call("bad")).status === 401);
const C = (media: unknown[]) => [{ case_id: "11111111-1111-1111-1111-111111111111", kind: "post", content_id: "c", author_id: "a", media }];
const X = '{"category":"explicit_sexual","score":0.95}', S = '{"category":"safe","score":0.9}';
setClaimed(C([{ url: "u/a.jpg", type: "image" }])); cf = { a: X, b: X };
await call("good"); ok("both models high -> high", verdict()?.p_conf === "high", JSON.stringify(calls));
setClaimed(C([{ url: "u/a.jpg", type: "image" }])); cf = { a: X, b: S };
await call("good"); ok("disagree -> medium", verdict()?.p_conf === "medium");
setClaimed(C([{ url: "u/a.jpg", type: "image" }])); cf = { a: S, b: S };
await call("good"); ok("safe -> low", verdict()?.p_conf === "low");
setClaimed(C([{ url: "u/a.jpg", type: "image" }])); cf = { a: "ERR", b: "ERR" };
await call("good"); ok("both models down -> released for retry", !verdict() && calls.some((c) => c.name === "mod_release_case"));
setClaimed(C([{ url: "u/a.jpg", type: "image" }])); cf = { a: X, b: "ERR" };
await call("good"); ok("one model down + high -> medium", verdict()?.p_conf === "medium");
setClaimed(C([{ url: "u/missing.jpg", type: "image" }])); cf = { a: S, b: S };
await call("good"); ok("download fail -> retry", !verdict() && calls.some((c) => c.name === "mod_release_case"));
setClaimed(C([{ url: "u/big.jpg", type: "image" }]));
await call("good"); ok("too big -> skipped", calls.some((c) => c.name === "mod_mark_skipped"));
setClaimed(C([{ url: "u/a.jpg", type: "image" }, { url: "u/b.jpg", type: "image" }])); cf = { a: S, b: S };
await call("good"); ok("clean multi-image -> low", verdict()?.p_conf === "low");
setClaimed(C([{ url: "u/v.mp4", type: "video" }])); gem = X;
await call("good"); ok("video single reading -> medium max", verdict()?.p_conf === "medium", JSON.stringify(verdict()));
setClaimed(C([{ url: "u/v.mp4", type: "video" }])); gem = S;
await call("good"); ok("safe video -> low", verdict()?.p_conf === "low");
console.log("FAILS", f); if (f) Deno.exit(1);
