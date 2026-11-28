import { beforeEach, describe, expect, it, vi } from "vitest";

const rn = vi.hoisted(() => ({
  Platform: { OS: "android" as string },
  Alert: { alert: () => {} },
  I18nManager: {
    isRTL: false,
    allowed: [] as boolean[],
    forced: [] as boolean[],
    allowRTL(v: boolean) {
      this.allowed.push(v);
    },
    forceRTL(v: boolean) {
      this.forced.push(v);
      this.isRTL = v;
    },
  },
}));
vi.mock("react-native", () => rn);
vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: async () => null, setItem: async () => {} } }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: null } }) },
    from: () => ({ update: () => ({ eq: async () => ({}) }) }),
  },
}));

import { RTL_LANGS, UI_LANGS, applyDirection } from "@/lib/i18n";
import { CATALOG } from "@/lib/i18n-catalog/dicts";
import stats from "@/lib/i18n-catalog/stats.json";

beforeEach(() => {
  rn.Platform.OS = "android";
  rn.I18nManager.isRTL = false;
  rn.I18nManager.allowed = [];
  rn.I18nManager.forced = [];
});

describe("interface direction", () => {
  it("lists the right-to-left languages the app ships, and Arabic first", () => {
    for (const l of ["ar", "ur", "fa", "ckb", "he", "ps", "sd", "ug", "yi", "dv"]) expect(RTL_LANGS).toContain(l);
    for (const l of ["en", "fr", "de", "es", "tr", "id"]) expect(RTL_LANGS).not.toContain(l);
    expect(RTL_LANGS).toContain(UI_LANGS[0].code);
  });

  it("asks for a restart only when the layout direction really flips", () => {
    expect(applyDirection("ar")).toBe(true);
    expect(rn.I18nManager.forced).toEqual([true]);
    rn.I18nManager.isRTL = true;
    expect(applyDirection("ar")).toBe(false);
    expect(applyDirection("en")).toBe(true);
    expect(rn.I18nManager.forced).toEqual([true, false]);
    rn.I18nManager.isRTL = false;
    expect(applyDirection("en")).toBe(false);
    expect(rn.I18nManager.allowed.at(-1)).toBe(false);
  });

  it("never touches direction on web", () => {
    rn.Platform.OS = "web";
    expect(applyDirection("ar")).toBe(false);
    expect(rn.I18nManager.forced).toEqual([]);
  });
});

describe("language picker list", () => {
  it("has unique codes and always offers Arabic, English, French and German", () => {
    const codes = UI_LANGS.map((l) => l.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const l of ["ar", "en", "fr", "de"]) expect(codes).toContain(l);
    for (const l of UI_LANGS) {
      expect(l.label.length).toBeGreaterThan(0);
      expect(l.native.length).toBeGreaterThan(0);
    }
  });

  it("hides languages below 97% coverage and keeps the complete ones", () => {
    const codes = UI_LANGS.map((l) => l.code);
    for (const [code, s] of Object.entries(stats as Record<string, { done: number; total: number }>)) {
      const coverage = s.total ? s.done / s.total : 0;
      if (coverage >= 0.97) expect(codes, `${code} is ${Math.round(coverage * 100)}% done`).toContain(code);
      else expect(codes, `${code} is only ${Math.round(coverage * 100)}% done`).not.toContain(code);
    }
    expect(codes).not.toContain("hu");
  });

  it("offers no language that would fall back to English for most strings", () => {
    for (const { code } of UI_LANGS) {
      if (code === "ar") continue;
      const dict = CATALOG[code] ?? {};
      const source = Object.keys(CATALOG.en);
      const missing = source.filter((k) => !dict[k]).length;
      expect(missing / source.length, `${code} misses ${missing} strings`).toBeLessThan(0.03);
    }
  });
});
