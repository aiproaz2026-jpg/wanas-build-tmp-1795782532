import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ data: {} as Record<string, string> }));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => store.data[k] ?? null,
    setItem: async (k: string, v: string) => { store.data[k] = v; },
  },
}));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) }, from: () => ({ upsert: async () => ({}) }), rpc: async () => ({ data: null }) } }));
vi.mock("@/lib/user-state", () => ({ pullUserState: async () => null, pushUserState: async () => {} }));

beforeEach(() => {
  store.data = {};
  vi.resetModules();
});

describe("content preferences", () => {
  it("keeps remote settings that this device never touched", async () => {
    store.data["wanas.content-prefs.v1"] = JSON.stringify({ messages: { a: false } });
    vi.resetModules();
    vi.doMock("@/lib/user-state", () => ({
      pullUserState: async () => ({ messages: { a: true, b: true }, posts: { x: true } }),
      pushUserState: async () => {},
    }));
    const cp = await import("@/lib/content-prefs");
    expect(await cp.getContentPref("messages", "a", true)).toBe(false);
    expect(await cp.getContentPref("messages", "b", false)).toBe(true);
    expect(await cp.getContentPref("posts", "x", false)).toBe(true);
    expect(await cp.getContentPref("clips", "missing", "default")).toBe("default");
  });

  it("returns the fallback before the first load finishes", async () => {
    vi.resetModules();
    const cp = await import("@/lib/content-prefs");
    expect(cp.peekContentPref("posts", "anything", true)).toBe(true);
  });
});
