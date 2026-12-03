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

/** عدّاد الإشعارات: ثيم «أورورا زجاجي» = أحمر، وكل الثيمات التانية = بنفسجي (بنفسجي أورورا المرجعي #6D5CE0). مفيش أصفر. */
export function badgeColorFor(bg: string | undefined | null): string {
  return (bg ?? "").toUpperCase() === "#2A1A4F" ? "#E5484D" : "#6D5CE0";
}
