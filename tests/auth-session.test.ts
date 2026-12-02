import { describe, expect, it } from "vitest";
import { GoTrueClient } from "@supabase/auth-js";
import { withRefreshGuard } from "../lib/auth-fetch";
import { createResilientStorage, readStoredSession, type KV } from "../lib/auth-storage";
import { lockDurationMs, loginLockSeconds, recordLoginFailure, recordLoginSuccess } from "../lib/login-guard";

const KEY = "sb-test-auth-token";
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (exp: number) => `${b64({ alg: "HS256" })}.${b64({ sub: "u1", exp, aud: "authenticated", role: "authenticated" })}.sig`;
const mem = (): KV & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } };
};
const user = { id: "u1", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01", email: "a@b.c" };
const expiredSession = () => ({ access_token: jwt(Math.floor(Date.now() / 1000) - 3600), refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) - 3600, user });

function client(storage: KV, fetchImpl: typeof fetch) {
  return new GoTrueClient({ url: "https://x.supabase.co/auth/v1", headers: { apikey: "k" }, storageKey: KEY, storage: storage as never, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false, fetch: withRefreshGuard(fetchImpl) });
}
const json = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe.concurrent("persistent session", () => {
  for (const [name, f] of [
    ["offline (fetch throws)", async () => { throw new TypeError("Network request failed"); }],
    ["server 500", async () => json(500, { message: "boom" })],
    ["server 503", async () => json(503, { message: "unavailable" })],
    ["rate limited 429", async () => json(429, { message: "slow down" })],
  ] as const) {
    it(`keeps the session when refresh fails: ${name}`, async () => {
      const store = mem();
      store.m.set(KEY, JSON.stringify(expiredSession()));
      const c = client(store, f as unknown as typeof fetch);
      await c.getSession();
      expect(store.m.get(KEY)).toBeTruthy(); // لسه محفوظة
      const stored = await readStoredSession(store, KEY);
      expect(stored?.user.id).toBe("u1");
    }, 60_000);
  }

  it("server revoke (invalid refresh token) does log out", async () => {
    const store = mem();
    store.m.set(KEY, JSON.stringify(expiredSession()));
    const c = client(store, (async () => json(400, { code: "refresh_token_not_found", error_code: "refresh_token_not_found", message: "Invalid Refresh Token: Refresh Token Not Found" })) as unknown as typeof fetch);
    await c.getSession();
    expect(await readStoredSession(store, KEY)).toBeNull();
  });

  it("401/other unknown refresh error keeps the session (not a definitive revoke)", async () => {
    const store = mem();
    store.m.set(KEY, JSON.stringify(expiredSession()));
    const c = client(store, (async () => json(401, { message: "weird proxy error" })) as unknown as typeof fetch);
    await c.getSession();
    expect(store.m.get(KEY)).toBeTruthy();
  }, 60_000);

  it("session_not_found (password change / global signout / revoke) logs out", async () => {
    const store = mem();
    store.m.set(KEY, JSON.stringify(expiredSession()));
    const c = client(store, (async () => json(400, { error_code: "session_not_found", message: "Session not found" })) as unknown as typeof fetch);
    await c.getSession();
    expect(await readStoredSession(store, KEY)).toBeNull();
  });

  it("successful refresh rotates the token in storage", async () => {
    const store = mem();
    store.m.set(KEY, JSON.stringify(expiredSession()));
    const fresh = { access_token: jwt(Math.floor(Date.now() / 1000) + 3600), refresh_token: "r2", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user };
    const c = client(store, (async () => json(200, fresh)) as unknown as typeof fetch);
    const { data } = await c.getSession();
    expect(data.session?.refresh_token).toBe("r2");
    expect((await readStoredSession(store, KEY))?.refresh_token).toBe("r2");
  });

  it("user sign out clears the stored session", async () => {
    const store = mem();
    store.m.set(KEY, JSON.stringify({ ...expiredSession(), access_token: jwt(Math.floor(Date.now() / 1000) + 3000), expires_at: Math.floor(Date.now() / 1000) + 3000 }));
    const c = client(store, (async () => new Response(null, { status: 204 })) as unknown as typeof fetch);
    await c.signOut();
    expect(await readStoredSession(store, KEY)).toBeNull();
  });
});

describe.concurrent("resilient storage", () => {
  it("survives a transient primary read failure via retry and mirror", async () => {
    const primary = mem(); const mirror = mem();
    const st = createResilientStorage(primary, mirror);
    await st.setItem("k", "v");
    let n = 0;
    const flaky: KV = { ...primary, getItem: () => { if (n++ < 5) throw new Error("keystore"); return primary.m.get("k") ?? null; } };
    const st2 = createResilientStorage(flaky, mirror);
    expect(await st2.getItem("k")).toBe("v");
  });
  it("restores from mirror when primary came back empty, and remove clears both", async () => {
    const primary = mem(); const mirror = mem();
    const st = createResilientStorage(primary, mirror);
    await st.setItem("k", "v");
    primary.m.clear();
    expect(await st.getItem("k")).toBe("v");
    expect(primary.m.get("k")).toBe("v");
    await st.removeItem("k");
    expect(await st.getItem("k")).toBeNull();
  });
  it("primary write failure still saves to the mirror", async () => {
    const mirror = mem();
    const bad: KV = { getItem: () => null, setItem: () => { throw new Error("x"); }, removeItem: () => {} };
    const st = createResilientStorage(bad, mirror);
    await st.setItem("k", "v");
    expect(await st.getItem("k")).toBe("v");
  });
  it("end to end: GoTrue keeps session through keystore read glitch", async () => {
    const primary = mem(); const mirror = mem();
    const good = createResilientStorage(primary, mirror);
    await good.setItem(KEY, JSON.stringify({ ...expiredSession(), expires_at: Math.floor(Date.now() / 1000) + 3000, access_token: jwt(Math.floor(Date.now() / 1000) + 3000) }));
    let n = 0;
    const flaky: KV = { ...primary, getItem: (k) => { if (n++ < 3) throw new Error("keystore"); return primary.m.get(k) ?? null; } };
    const c = client(createResilientStorage(flaky, mirror) as never, (async () => json(500, {})) as unknown as typeof fetch);
    const { data } = await c.getSession();
    expect(data.session?.user.id).toBe("u1");
  });
});

describe("login guard", () => {
  it("locks after 5 wrong attempts with doubling delay, resets on success", async () => {
    const kv = mem(); const t0 = 1_000_000;
    for (let i = 0; i < 4; i++) expect(await recordLoginFailure(kv, "A@b.c", t0 + i)).toBe(0);
    expect(await loginLockSeconds(kv, "a@b.c", t0 + 10)).toBe(0);
    expect(await recordLoginFailure(kv, "a@b.c", t0 + 5)).toBe(30);
    expect(await loginLockSeconds(kv, "a@b.c", t0 + 5)).toBe(30);
    expect(await loginLockSeconds(kv, "a@b.c", t0 + 31_000)).toBe(0);
    expect(await recordLoginFailure(kv, "a@b.c", t0 + 40_000)).toBe(60);
    expect(await loginLockSeconds(kv, "other@b.c", t0 + 40_001)).toBe(0);
    await recordLoginSuccess(kv, "a@b.c");
    expect(await loginLockSeconds(kv, "a@b.c", t0 + 40_001)).toBe(0);
    expect(lockDurationMs(50)).toBe(15 * 60_000);
  });
});
