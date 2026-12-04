import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("npm:@supabase/supabase-js@2", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "11111111-1111-1111-1111-111111111111" } } }) },
    from: () => ({ select: async () => ({ data: USAGE }) }),
    rpc: async () => ({ data: true }),
  }),
}));
vi.mock("jsr:@supabase/functions-js/edge-runtime.d.ts", () => ({}));

let USAGE: { provider: string; bytes: number }[] = [];
const ENV: Record<string, string> = {
  SUPABASE_URL: "http://x", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s",
  B2_KEY_ID: "k", B2_APP_KEY: "s", B2_BUCKET: "bb", B2_ENDPOINT: "s3.eu-central-003.backblazeb2.com",
  TIGRIS_ACCESS_KEY_ID: "tk", TIGRIS_SECRET_ACCESS_KEY: "ts", TIGRIS_BUCKET: "tb", TIGRIS_ENDPOINT: "https://t3.storage.dev",
};
let handler: (r: Request) => Promise<Response>;
let mod: typeof import("../supabase/functions/media-sign/index");
beforeAll(async () => {
  (globalThis as any).Deno = { env: { get: (k: string) => ENV[k] }, serve: (h: any) => { handler = h; } };
  mod = await import("../supabase/functions/media-sign/index");
});
const post = (b: unknown) => handler(new Request("http://m", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify(b) }));

describe("media-sign multi-provider storage failover", () => {
  it("returns b2 first then tigris, each with its own signed URL and ref", async () => {
    USAGE = [];
    const j = await (await post({ action: "put", size: 1000, mime: "video/mp4", name: "a.mp4" })).json();
    expect(j.providers.map((p: any) => p.provider)).toEqual(["b2", "tigris"]);
    expect(j.providers[0].url).toContain("backblazeb2.com");
    expect(j.providers[1].url).toContain("t3.storage.dev");
    expect(j.providers[1].ref).toMatch(/^b2\/[0-9a-f-]{36}\/tg-/);
    expect(j.providers[0].ref).not.toMatch(/\/tg-/);
  });
  it("skips b2 when it is out of quota and offers only tigris", async () => {
    USAGE = [{ provider: "b2", bytes: 9_000_000_000 }];
    const j = await (await post({ action: "put", size: 1000, mime: "image/png", name: "a.png" })).json();
    expect(j.providers.map((p: any) => p.provider)).toEqual(["tigris"]);
  });
  it("507 when every provider is full", async () => {
    USAGE = [{ provider: "b2", bytes: 9_000_000_000 }, { provider: "tigris", bytes: 4_500_000_000 }];
    expect((await post({ action: "put", size: 1000, mime: "x/y", name: "a.bin" })).status).toBe(507);
    const st = await (await post({ action: "status" })).json();
    expect(st.big).toBe(false);
  });
  it("status stays big while one provider has room", async () => {
    USAGE = [{ provider: "b2", bytes: 9_000_000_000 }];
    expect((await (await post({ action: "status" })).json()).big).toBe(true);
  });
  it("GET redirects to the provider that owns the file (by name prefix)", async () => {
    const uid = "11111111-1111-1111-1111-111111111111";
    const tg = await handler(new Request(`http://m?r=${encodeURIComponent(`b2/${uid}/tg-1-abcd1234.mp4`)}`));
    expect(tg.status).toBe(302); expect(tg.headers.get("location")).toContain("t3.storage.dev");
    const b2 = await handler(new Request(`http://m?r=${encodeURIComponent(`b2/${uid}/1-abcd1234.mp4`)}`));
    expect(b2.headers.get("location")).toContain("backblazeb2.com");
  });
  it("works with only one provider configured", () => {
    const only = mod.providers((k) => (k.startsWith("TIGRIS") ? ENV[k] : undefined));
    expect(only.map((p) => p.id)).toEqual(["tigris"]);
    expect(mod.provFor(only, "b2/u/1-x.mp4")).toBeUndefined();
  });
});
