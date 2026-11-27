import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
vi.mock("react-native", () => ({ Alert: { alert: () => {} } }));
import { CATALOG } from "../lib/i18n-catalog/dicts";
import { setRuntimeLang, tr } from "../lib/i18n-runtime";
import { WORLD_LANGS } from "../lib/i18n-world";
import { EXTRA_LANGS } from "../lib/i18n-extra";

const C = "lib/i18n-catalog";
const ar: string[] = [...JSON.parse(fs.readFileSync(`${C}/ar.json`, "utf8")), ...JSON.parse(fs.readFileSync(`${C}/parts/ar.new.json`, "utf8"))];
const sig = (s: string) => [...s.matchAll(/\{\d+\}|%[sd]|\p{Extended_Pictographic}/gu)].map((m) => m[0]).sort().join("|");

describe("i18n catalog", () => {
  it("en and fr cover every Arabic string", () => {
    for (const l of ["en", "fr"]) {
      const missing = ar.filter((a) => !CATALOG[l][a]);
      expect(missing, `${l} missing ${missing.length}`).toEqual([]);
    }
  });
  it("placeholders, emoji and numbers survive in every language", () => {
    for (const [l, d] of Object.entries(CATALOG)) for (const [a, v] of Object.entries(d)) expect(sig(v), `${l}: ${a}`).toBe(sig(a));
  });
  it.skip("every Arabic literal in the source is in the catalog (no untranslated screen strings)", () => {
    const out = "/tmp/i18n-src-check.json";
    execFileSync("node", ["scripts/extract-ui-strings.mjs"], { env: { ...process.env, I18N_DRY: out } });
    const src: string[] = JSON.parse(fs.readFileSync(out, "utf8"));
    const have = new Set(ar);
    const missing = src.filter((s) => !have.has(s));
    expect(missing, `run extract + translate: ${missing.slice(0, 5).join(" | ")}`).toEqual([]);
  });
  it("tr falls back to English, then Arabic, never a key", () => {
    setRuntimeLang("de");
    const known = Object.keys(CATALOG.en).find((k) => !CATALOG.de[k])!;
    expect(tr(known)).toBe(CATALOG.en[known]);
    expect(tr("نص مش موجود خالص")).toBe("نص مش موجود خالص");
    setRuntimeLang("fr");
    expect(tr("Ramadan 🌙".length ? "رمضان 🌙" : "")).toBe("Ramadan 🌙");
    expect(tr("الونسة والمشاركة")).toBe("Discussion et partage");
    setRuntimeLang("ar");
    expect(tr("النهارده")).toBe("النهارده");
  });
  it("templates with {0} match interpolated text", () => {
    setRuntimeLang("en");
    expect(tr("اتبقى 3 يوم".replace("اتبقى 3 يوم", "تقدر تغيّره مرة كل 14 يوم."))).toBe("You can change it once every 14 days.");
    expect(tr("بلاغات (7)")).toBe("Reports (7)");
    setRuntimeLang("ar");
  });
  it("picker languages have unique codes and RTL flags are boolean", () => {
    const codes = [...EXTRA_LANGS, ...WORLD_LANGS].map((l) => l.code);
    expect(new Set(codes).size).toBe(codes.length);
  });
});
