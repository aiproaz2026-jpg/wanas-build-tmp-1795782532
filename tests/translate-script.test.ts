import { beforeEach, describe, expect, it, vi } from "vitest";

const rn = vi.hoisted(() => ({
  Platform: { OS: "android" as string },
  Alert: { alert: () => {} },
  NativeModules: {},
  I18nManager: { allowRTL() {}, forceRTL() {}, isRTL: false },
}));
vi.mock("react-native", () => rn);
vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: async () => null, setItem: async () => {} } }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getUser: async () => ({ data: { user: null } }) }, from: () => ({ update: () => ({ eq: async () => ({}) }) }) } }));

async function fresh() {
  vi.resetModules();
  return await import("@/lib/translate");
}

beforeEach(() => {
  rn.Platform.OS = "android";
});

describe("translate script detection", () => {
  it("measures the Arabic share of the letters only", async () => {
    const t = await fresh();
    expect(t.arabicShare("مرحبا")).toBe(1);
    expect(t.arabicShare("hello")).toBe(0);
    expect(t.arabicShare("")).toBe(0);
    expect(t.arabicShare("!! 123")).toBe(0);
    const mixed = t.arabicShare("مرحبا ١٢٣");
    expect(mixed).toBeLessThanOrEqual(1);
    expect(mixed).toBe(1);
  });

  it("knows when the text is already in the target language", async () => {
    const t = await fresh();
    expect(t.sameScriptAsTarget("مرحبا", "ar")).toBe(true);
    expect(t.sameScriptAsTarget("مرحبا", "masri")).toBe(true);
    expect(t.sameScriptAsTarget("hello", "ar")).toBe(false);
    expect(t.sameScriptAsTarget("hello", "en")).toBe(true);
  });
});

