import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("npm:@supabase/supabase-js@2", () => ({ createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, rpc: async () => ({ data: true }) }) }));
vi.mock("jsr:@supabase/functions-js/edge-runtime.d.ts", () => ({}));
const ENV: Record<string, string> = { SUPABASE_URL: "http://x", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s", GEMINI_API_KEY: "g", GROQ_API_KEY: "q" };
let mod: typeof import("../supabase/functions/ai-tts/index");
let plan: (u: string) => Response | undefined = () => undefined;
const calls: string[] = [];
beforeAll(async () => {
  (globalThis as any).Deno = { env: { get: (k: string) => ENV[k] }, serve: () => {} };
  globalThis.fetch = (async (u: any) => { const s = String(u); calls.push(s); return plan(s) ?? new Response("{}", { status: 404 }); }) as any;
  mod = await import("../supabase/functions/ai-tts/index");
});
beforeEach(() => { mod.resetCool(); calls.length = 0; });
const pcm = btoa("\u0001\u0002".repeat(2000));
const gemOk = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: pcm } }] } }] }));
const models = () => new Response(JSON.stringify({ models: [{ name: "models/gemini-x-flash-tts" }] }));
describe("ai-tts failover", () => {
  it("uses gemini first and wraps PCM in a WAV", async () => {
    plan = (u) => (u.includes("/models?") ? models() : u.includes(":generateContent") ? gemOk() : undefined);
    const r: any = await mod.speak("مرحبا", "f");
    expect(r.ok).toBe(true); expect(r.provider).toBe("gem"); expect(r.mime).toBe("audio/wav");
    expect(atob(r.audio_b64).slice(0, 4)).toBe("RIFF");
  });
  it("fails over to groq when gemini is rate limited", async () => {
    plan = (u) => (u.includes("/models?") ? models() : u.includes("generativelanguage") ? new Response("quota", { status: 429 }) : u.includes("groq.com") ? new Response(new Uint8Array([82, 73, 70, 70, 1, 2, 3])) : undefined);
    const r: any = await mod.speak("مرحبا", "m");
    expect(r.provider).toBe("groq"); expect(r.tried[0]).toMatch(/^gem:429/);
  });
  it("falls back to device voice when every provider fails (zero drop)", async () => {
    plan = (u) => (u.includes("/models?") ? models() : new Response("down", { status: 503 }));
    const r: any = await mod.speak("مرحبا", "f");
    expect(r.ok).toBe(false); expect(r.fallback).toBe("device"); expect(r.tried.length).toBe(2);
  });
  it("skips a cooling provider on the next call without hitting it", async () => {
    plan = (u) => (u.includes("/models?") ? models() : u.includes("generativelanguage") ? new Response("quota", { status: 429 }) : new Response(new Uint8Array([1, 2, 3, 4])));
    await mod.speak("a", "f"); calls.length = 0;
    const r: any = await mod.speak("b", "f");
    expect(r.provider).toBe("groq"); expect(calls.some((c) => c.includes("generativelanguage"))).toBe(false);
  });
  it("pcmToWav writes a valid header", () => {
    const w = mod.pcmToWav(new Uint8Array(100), 24000);
    expect(w.length).toBe(144); expect(new DataView(w.buffer).getUint32(24, true)).toBe(24000);
  });
});
