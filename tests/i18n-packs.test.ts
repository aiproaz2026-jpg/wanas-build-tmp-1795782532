import { describe, expect, it, vi } from "vitest";
vi.mock("react-native", () => ({ Alert: { alert: () => {} } }));
const store: Record<string, string> = {};
vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: async (k: string) => store[k] ?? null, setItem: async (k: string, v: string) => { store[k] = v; } } }));
import { applyPack, setRuntimeLang, tr } from "../lib/i18n-runtime";
import { applyCachedPack, refreshPack } from "../lib/i18n-packs";

describe("downloadable language packs", () => {
  it("pack overrides bundled and unknown languages work; English still the fallback", () => {
    setRuntimeLang("sw");
    expect(tr("النهارده")).toBe("Today"); // sw has no bundled catalog: English fallback
    expect(applyPack("sw", { "النهارده": "Leo" })).toBe(1);
    expect(tr("النهارده")).toBe("Leo");
    expect(tr("الونسة والمشاركة")).toBe("Chat and sharing"); // not in pack: English
    setRuntimeLang("ar");
  });
  it("rejects entries that lose placeholders or emoji, and junk input", () => {
    expect(applyPack("sw", { "بلاغات ({0})": "Ripoti", "رمضان 🌙": "Ramadhani" })).toBe(0);
    expect(applyPack("sw", null)).toBe(0);
    expect(applyPack("sw", { "بلاغات ({0})": "Ripoti ({0})" })).toBe(1);
    setRuntimeLang("sw");
    expect(tr("بلاغات (4)")).toBe("Ripoti (4)");
    setRuntimeLang("ar");
  });
  it("cached pack applies offline; failed fetch never throws or changes anything", async () => {
    store["wanas.i18n.pack.hu"] = JSON.stringify({ v: 3, d: { "النهارده": "Ma" } });
    expect(await applyCachedPack("hu")).toBe(3);
    vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
    expect(await refreshPack("hu", 3)).toBe(false);
    vi.stubGlobal("fetch", async (u: string) => (String(u).includes("manifest") ? { ok: true, json: async () => ({ hu: 4 }) } : { ok: true, json: async () => ({ v: 4, d: { "النهارده": "Ma!" } }) }));
    expect(await refreshPack("hu", 3)).toBe(true);
    expect(await refreshPack("hu", 4)).toBe(false);
    setRuntimeLang("hu");
    expect(tr("النهارده")).toBe("Ma!");
    setRuntimeLang("ar");
  });
});
