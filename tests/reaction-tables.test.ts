import { beforeEach, describe, expect, it, vi } from "vitest";

const rn = vi.hoisted(() => ({ Platform: { OS: "android" as string } }));
vi.mock("react-native", () => rn);
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { colors, reactions } from "@/constants/wanas";
import { REACTION_ART } from "@/lib/reaction-art";
import { EXTRA_TONES, TONES, TONE_LABELS } from "@/lib/social";
import { setActiveWanasScheme } from "@/lib/theme-runtime";

beforeEach(() => {
  rn.Platform.OS = "android";
  setActiveWanasScheme("dark");
});

describe("reaction table", () => {
  it("has nine reactions with unique names", () => {
    expect(reactions).toHaveLength(9);
    expect(new Set(reactions.map((r) => r.type)).size).toBe(9);
  });

  it("gives every reaction an emoji and a brand colour", () => {
    for (const r of reactions) {
      expect(r.emoji.length, r.type).toBeGreaterThan(0);
      expect(r.color, r.type).toMatch(/^#[0-9A-F]{6}$/i);
    }
    expect(new Set(reactions.map((r) => r.color)).size).toBe(9);
  });

  it("has artwork for exactly the stored reaction names", () => {
    const types = reactions.map((r) => r.type).sort();
    expect(Object.keys(REACTION_ART).sort()).toEqual(types);
    for (const svg of Object.values(REACTION_ART)) expect(svg.startsWith("<svg")).toBe(true);
  });
});

describe("theme colours", () => {
  it("resolves the brand palette for the active scheme", () => {
    setActiveWanasScheme("dark");
    expect(colors.background).toBe("#000000");
    expect(colors.text).toBe("#FFFFFF");
    expect(colors.gold).toBe("#F2C85B");
    expect(colors.surface).toBe("#121218");

    setActiveWanasScheme("light");
    expect(colors.background).toBe("#FFFFFF");
    expect(colors.text).toBe("#000000");
    expect(colors.goldText).toBe("#7A5700");
    expect(colors.surface).toBe("#F4F4F7");
  });

  it("hands CSS variables to the web build and raw hex to native", () => {
    rn.Platform.OS = "web";
    expect(colors.background).toBe("var(--color-background)");
    expect(colors.red).toBe("var(--wanas-red)");
    expect(colors.purple).toBe("#9B6DE8");
    rn.Platform.OS = "android";
    expect(colors.background).toBe("#000000");
  });
});

describe("verification tones", () => {
  it("labels every tone the app can grant, and nothing else", () => {
    const all = [...TONES, ...EXTRA_TONES];
    expect(TONES).toHaveLength(6);
    expect(EXTRA_TONES).toHaveLength(9);
    expect(new Set(all).size).toBe(all.length);
    for (const tone of all) expect(TONE_LABELS[tone], tone).toBeTruthy();
    expect(Object.keys(TONE_LABELS).sort()).toEqual([...all].sort());
  });
});
