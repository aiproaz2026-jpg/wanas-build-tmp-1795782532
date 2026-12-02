import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("npm:@supabase/supabase-js@2", () => ({ createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) }));
vi.mock("jsr:@supabase/functions-js/edge-runtime.d.ts", () => ({}));

const ENV: Record<string, string> = { SUPABASE_URL: "http://x", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "svc", GROQ_API_KEY: "g", OPENROUTER_API_KEY: "o", HF_TOKEN: "h", CF_ACCOUNT_ID: "acc", CF_API_TOKEN: "t" };
let handler: (r: Request) => Promise<Response>;
let calls: string[] = [];
type Plan = (url: string, init: RequestInit) => Response | undefined;
let plan: Plan = () => undefined;

beforeAll(async () => {
  (globalThis as any).Deno = { env: { get: (k: string) => ENV[k] }, serve: (h: any) => { handler = h; } };
  globalThis.fetch = (async (url: any, init: any) => { const u = String(url); calls.push(u); return plan(u, init) ?? new Response("{}", { status: 404 }); }) as any;
  await import("../supabase/functions/ai-gateway/index");
});
const post = (body: unknown, auth = "Bearer svc") => handler(new Request("http://g", { method: "POST", headers: { authorization: auth }, body: JSON.stringify(body) }));
const audio = btoa("x".repeat(20000));
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s });

describe("ai-gateway rotation (mocked network)", () => {
  it("rotates past 429/503/empty/errors to the first working speech model", async () => {
    calls = []; let n = 0;
    plan = (u) => {
      if (u.includes("groq.com")) return json({ error: "rate" }, 429);
      if (u.includes("api.cloudflare.com") && u.includes("/ai/run/")) return n++ === 0 ? json({}, 503) : json({ success: true, result: { text: "اهلا يا جماعة", segments: [{ start: 0, end: 2, text: "اهلا يا جماعة", no_speech_prob: 0.01, avg_logprob: -0.2 }] } });
      if (u.includes("huggingface")) return json({ text: "hello from hf" });
      return json({ error: "x" }, 500);
    };
    const r = await (await post({ pool: "speech", audio_b64: audio, mime: "audio/mp4" })).json();
    expect(r.ok).toBe(true);
    expect(r.text.length).toBeGreaterThan(3);
    expect(r.tried.length).toBeGreaterThan(0);
    expect(r.tried.every((t: any) => t.id !== r.model)).toBe(true);
  });
  it("cooled-down models are skipped on the next request", async () => {
    calls = [];
    await post({ pool: "speech", audio_b64: audio, mime: "audio/mp4" });
    expect(calls.filter((c) => c.includes("groq.com")).length).toBe(0);
  });
  it("no-speech guard turns a whisper hallucination into none:true", async () => {
    plan = (u) => (u.includes("huggingface") || u.includes("/ai/run/")) ? json(u.includes("/ai/run/") ? { success: true, result: { text: "اشتركوا في القناة" } } : { text: "اشتركوا في القناة" }) : json({}, 500);
    // نمسح الراحة بموديلات جديدة: نكرر لحد ما واحد يرد
    let r: any;
    for (let i = 0; i < 4 && !(r?.ok); i++) r = await (await post({ pool: "speech", audio_b64: audio, mime: "audio/mp4" })).json();
    expect(r.ok).toBe(true);
    expect(r.none).toBe(true);
    expect(r.text).toBe("");
  });
  it("tiny audio never hits the network", async () => {
    calls = [];
    const r = await (await post({ pool: "speech", audio_b64: btoa("abc"), mime: "audio/mp4" })).json();
    expect(r.none).toBe(true); expect(calls.length).toBe(0);
  });
  it("image pool rotates and returns text; video native then frames", async () => {
    plan = (u) => u.includes("openrouter.ai") ? json({ choices: [{ message: { content: "صورة قطة" } }] }) : json({}, 503);
    const ri = await (await post({ pool: "image", image_b64: "AAAA", prompt: "p" })).json();
    expect(ri.ok).toBe(true); expect(ri.text).toBe("صورة قطة");
    const rv = await (await post({ pool: "video", video_b64: "AAAA", mime: "video/mp4", frames_b64: ["AAAA", "BBBB"], prompt: "p" })).json();
    expect(rv.ok).toBe(true);
  });
  it("all down -> friendly error, no key leaks", async () => {
    plan = () => json({ error: "down" }, 503);
    const res = await post({ pool: "image", image_b64: "AAAA" }); const txt = await res.text();
    expect(res.status).toBeGreaterThanOrEqual(502); expect(txt).not.toMatch(/Bearer|svc|"g"/);
  });
  it("auth: probe needs service role; bad body rejected", async () => {
    expect((await post({ pool: "speech", probe: true }, "Bearer userjwt")).status).toBe(403);
    expect((await post({ pool: "nope" })).status).toBe(400);
    const l = await (await post({ pool: "speech", list: true })).json();
    expect(l.entries.length).toBeGreaterThanOrEqual(20);
  });
  it("catalog candidates per pool", async () => {
    for (const [pool, min] of [["speech", 20], ["image", 25], ["video", 20]] as const) {
      const l = await (await post({ pool, list: true })).json();
      expect(l.entries.length, pool).toBeGreaterThanOrEqual(min);
    }
  });
});
