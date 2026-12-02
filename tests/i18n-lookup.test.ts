import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Alert: { alert: () => {} } }));

import { CATALOG } from "../lib/i18n-catalog/dicts";
import { applyPack, getRuntimeLang, setRuntimeLang, tr } from "../lib/i18n-runtime";

/** Arabic source string that exists in every catalog. */
const KNOWN = "النهارده";
const TEMPLATE = "بلاغات ({0})";

beforeEach(() => {
  applyPack("zz", {});
  setRuntimeLang("ar");
});

describe("i18n lookup", () => {
  it("returns the source string untouched in Arabic, and for anything that is not Arabic text", () => {
    setRuntimeLang("en");
    expect(tr(KNOWN)).toBe("Today");
    setRuntimeLang("ar");
    expect(tr(KNOWN)).toBe(KNOWN);
    setRuntimeLang("en");
    expect(tr("")).toBe("");
    expect(tr("Hello")).toBe("Hello");
    expect(tr(7 as unknown as string)).toBe(7);
    expect(tr(null as unknown as string)).toBe(null);
  });

  it("keeps the surrounding whitespace of a translated string", () => {
    setRuntimeLang("en");
    expect(tr("  النهارده  ")).toBe("  Today  ");
    expect(tr("النهارده\n")).toBe("Today\n");
  });

  it("matches a source string whose inner spacing was rewritten by the layout engine", () => {
    setRuntimeLang("en");
    expect(tr("الونسة  والمشاركة")).toBe("Chat and sharing");
    expect(tr(" الونسة والمشاركة\t")).toBe(" Chat and sharing\t");
  });

  it("falls back to English, then to the original Arabic, never to a key", () => {
    // القواميس بقت كاملة بعد تصليح مطابقة الـparts (٢ ديسمبر ٢٠٢٦). لو رجع أي نقص في الألماني
    // بنستخدمه كعيّنة، وإلا بنتأكد إن الترجمة الألمانية موجودة والمسار الإنجليزي محفوظ كـfallback.
    const gap = Object.keys(CATALOG.en).find((k) => !CATALOG.de[k]);
    setRuntimeLang("de");
    if (gap) expect(tr(gap)).toBe(CATALOG.en[gap]);
    else {
      const key = Object.keys(CATALOG.en)[0];
      expect(tr(key)).toBe(CATALOG.de[key]);
    }
    setRuntimeLang("xx");
    expect(tr(KNOWN)).toBe("Today");
    expect(tr("كلمة مش موجودة خالص")).toBe("كلمة مش موجودة خالص");
  });

  it("interpolates templates, including numbers and empty values", () => {
    setRuntimeLang("en");
    expect(tr("بلاغات (7)")).toBe("Reports (7)");
    expect(tr("بلاغات (0)")).toBe("Reports (0)");
    expect(tr("بلاغات ()")).toBe("Reports ()");
    expect(tr("بلاغات")).toBe("بلاغات");
    expect(tr("بلاغات (7) كمان")).toBe("بلاغات (7) كمان");
  });

  it("prefers the most specific template and honours reordered placeholders", () => {
    expect(applyPack("zz", { "تم {0}": "Done {0}", "تم {0} من {1}": "Done {0} of {1}" })).toBe(2);
    setRuntimeLang("zz");
    expect(tr("تم 3 من 4")).toBe("Done 3 of 4");
    expect(tr("تم 9")).toBe("Done 9");

    expect(applyPack("zz", { "أهلاً {0}، عندك {1}": "{1} unread for {0}" })).toBe(1);
    expect(tr("أهلاً سارة، عندك 4")).toBe("4 unread for سارة");
  });

  it("keeps RTL source text intact when the pack has no entry for it", () => {
    setRuntimeLang("zz");
    expect(tr("رسالة من غير ترجمة")).toBe("رسالة من غير ترجمة");
    expect(applyPack("zz", { "رسالة من غير ترجمة": "Untranslated message" })).toBe(1);
    expect(tr("رسالة من غير ترجمة")).toBe("Untranslated message");
  });
});

describe("language pack rules", () => {
  it("rejects junk, non-Arabic keys and blank values", () => {
    expect(applyPack("zz", null)).toBe(0);
    expect(applyPack("zz", undefined)).toBe(0);
    expect(applyPack("zz", "not a pack")).toBe(0);
    expect(applyPack("zz", ["x"])).toBe(0);
    expect(applyPack("zz", { Today: "Heute" })).toBe(0);
    expect(applyPack("zz", { [KNOWN]: "   " })).toBe(0);
    expect(applyPack("zz", { [KNOWN]: 42 })).toBe(0);
  });

  it("rejects translations that drop or invent placeholders and emoji", () => {
    expect(applyPack("zz", { [TEMPLATE]: "Reports" })).toBe(0);
    expect(applyPack("zz", { "رمضان 🌙": "Ramadan" })).toBe(0);
    expect(applyPack("zz", { "رمضان 🌙": "Ramadan 🌙🌙" })).toBe(0);
    expect(applyPack("zz", { [TEMPLATE]: "Ripoti ({0})", "رمضان 🌙": "Ramadhani 🌙" })).toBe(2);
  });

  it("keeps %s placeholders literal (they are validated, not interpolated)", () => {
    expect(applyPack("zz", { "مرحبا %s": "Hallo" })).toBe(0);
    expect(applyPack("zz", { "مرحبا %s": "Hallo %s" })).toBe(1);
    setRuntimeLang("zz");
    expect(tr("مرحبا %s")).toBe("Hallo %s");
    expect(tr("مرحبا أحمد")).toBe("مرحبا أحمد");
  });

  it("overrides the bundled catalog and clears stale entries when replaced", () => {
    setRuntimeLang("en");
    const bundled = tr(KNOWN);
    expect(applyPack("en", { [KNOWN]: "2day" })).toBe(1);
    expect(tr(KNOWN)).toBe("2day");
    expect(applyPack("en", {})).toBe(0);
    expect(tr(KNOWN)).toBe(bundled);
  });

  it("never translates while the interface is Arabic, even with a pack loaded", () => {
    expect(applyPack("ar", { [KNOWN]: "X" })).toBe(1);
    setRuntimeLang("ar");
    expect(tr(KNOWN)).toBe(KNOWN);
    expect(getRuntimeLang()).toBe("ar");
  });
});
