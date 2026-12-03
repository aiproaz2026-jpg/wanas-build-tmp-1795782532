import type { ViewStyle, TextStyle, ImageStyle } from "react-native";
import { brandPalette, type BrandPalette, type Scheme } from "@/constants/brand";

export type WanasStyle = ViewStyle | TextStyle | ImageStyle;

/** طبقة ألوان بتغلب الوضع الفاتح/الداكن — دي اللي بتخلي ثيمات الونسة الخمسة تسري على التطبيق كله. */
export type PaletteOverlay = Partial<BrandPalette> & { surface2?: string; surface3?: string };

type ThemeGlobal = typeof globalThis & {
  __WANAS_ACTIVE_SCHEME__?: Scheme;
  __WANAS_PALETTE__?: PaletteOverlay | null;
  __WANAS_THEME_KEY__?: number;
};

let activeScheme: Scheme = (globalThis as ThemeGlobal).__WANAS_ACTIVE_SCHEME__ ?? "dark";

function readActiveScheme(): Scheme {
  return (globalThis as ThemeGlobal).__WANAS_ACTIVE_SCHEME__ ?? activeScheme;
}

export function setActiveWanasScheme(scheme: Scheme) {
  activeScheme = scheme;
  (globalThis as ThemeGlobal).__WANAS_ACTIVE_SCHEME__ = scheme;
}

export function getActiveWanasScheme(): Scheme {
  return readActiveScheme();
}

export function getActiveBrandPalette() {
  return brandPalette[readActiveScheme()];
}

const paletteListeners = new Set<() => void>();

/** يرجّع إلغاء الاشتراك. */
export function subscribePalette(fn: () => void): () => void {
  paletteListeners.add(fn);
  return () => {
    paletteListeners.delete(fn);
  };
}

export function setActiveWanasPalette(p: PaletteOverlay | null) {
  // نفس الثيم بيتنادى مع كل تنقّل — من غير الحاجز ده كل انتقال بيعيد رسم التطبيق كله
  const prev = (globalThis as ThemeGlobal).__WANAS_PALETTE__ ?? null;
  if (JSON.stringify(prev) === JSON.stringify(p)) return;
  (globalThis as ThemeGlobal).__WANAS_PALETTE__ = p;
  (globalThis as ThemeGlobal).__WANAS_THEME_KEY__ = getThemeKey() + 1;
  paletteListeners.forEach((l) => l());
}

export function getActiveWanasPalette(): PaletteOverlay | null {
  return (globalThis as ThemeGlobal).__WANAS_PALETTE__ ?? null;
}

/** مفتاح بيتغيّر مع كل تبديل ثيم — بيخلي الكاش بتاع الأنماط يتجدد. */
export function getThemeKey(): number {
  return (globalThis as ThemeGlobal).__WANAS_THEME_KEY__ ?? 0;
}

/**
 * Returns a stable, read-only proxy whose style entries are created lazily and cached per theme.
 * This preserves existing module-level StyleSheet declarations while making screen styles
 * respond to theme changes on both native and web.
 */
export function themedStyles<T extends Record<PropertyKey, unknown>>(factory: () => T): T {
  const cache = new Map<string, T>();
  const current = () => {
    const key = `${readActiveScheme()}:${getThemeKey()}`;
    let styles = cache.get(key);
    if (!styles) {
      styles = factory();
      cache.set(key, styles);
    }
    return styles;
  };

  return new Proxy({} as T, {
    get(_target, property, receiver) {
      return Reflect.get(current(), property, receiver);
    },
    has(_target, property) {
      return Reflect.has(current(), property);
    },
    ownKeys() {
      return Reflect.ownKeys(current());
    },
    getOwnPropertyDescriptor(_target, property) {
      const descriptor = Reflect.getOwnPropertyDescriptor(current(), property);
      return descriptor ? { ...descriptor, configurable: true } : undefined;
    },
  });
}

/** لون عدّادات الإشعارات بيتبع الثيم: ثيم أزرق → أصفر، غير كده → بنفسجي (الافتراضي الذهبي). */
export function badgeColorFor(accent: string | undefined | null): string {
  const hex = (accent ?? "").replace("#", "");
  if (hex.length < 6) return "#9B6DE8";
  const r = parseInt(hex.slice(0, 2), 16) / 255, g = parseInt(hex.slice(2, 4), 16) / 255, b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  // أزرق/سماوي/بنفسجي-أزرق → أصفر
  return h >= 180 && h <= 265 ? "#E8C96A" : "#9B6DE8";
}

/** لون/ستايل عدّاد الإشعارات حسب الثيم: أورورا زجاجي = تدرّج بنفسجي وردي، ثيم أزرق = أصفر، غير كده = بنفسجي. */
export type BadgeStyle = { gradient?: string[]; solid?: string; text: string; border?: string; opacity?: number; shadow?: boolean };
export function badgeStyleFor(bg: string | undefined | null, accent: string | undefined | null): BadgeStyle {
  const b = (bg ?? "").toUpperCase();
  if (b === "#2A1A4F") return { solid: "rgba(0,0,0,0.47)", text: "#FFFFFF", border: "rgba(255,255,255,0.30)", shadow: true };
  const hex = (accent ?? "").replace("#", "");
  let h = 0;
  if (hex.length >= 6) {
    const r = parseInt(hex.slice(0, 2), 16) / 255, g = parseInt(hex.slice(2, 4), 16) / 255, bl = parseInt(hex.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, bl), min = Math.min(r, g, bl), d = max - min;
    if (d !== 0) {
      if (max === r) h = ((g - bl) / d) % 6; else if (max === g) h = (bl - r) / d + 2; else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
  }
  if (h >= 180 && h <= 265) return { solid: "#E8C96A", text: "#2A2105" };
  return { solid: "#9B6DE8", text: "#FFFFFF" };
}
