import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Appearance, View, useColorScheme as useSystemScheme } from "react-native";
import { colorScheme as nativewindColorScheme, vars } from "nativewind";

import { SchemeColors, type ColorScheme } from "@/constants/theme";
import { brandPalette } from "@/constants/brand";
import * as SecureStore from "expo-secure-store";
import { getThemeKey, setActiveWanasScheme, subscribePalette } from "@/lib/theme-runtime";

export type ThemeMode = "light" | "dark" | "system";
type ThemeContextValue = {
  colorScheme: ColorScheme;
  /** بيتغيّر مع كل تبديل لثيم الونسة — أي شاشة بتستهلكه بتترسم من جديد */
  themeKey: number;
  mode: ThemeMode;
  setColorScheme: (scheme: ColorScheme) => void;
  setThemeMode: (mode: ThemeMode) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const modeRef = useRef<ThemeMode>("system");
  // ونس وجهتها الأساسية لايت مود — الدارك مود اختياري من الإعدادات
  // الافتراضي "حسب الجهاز": الوضع الفعلي بيتبع نظام الموبايل ويتغيّر لايف.
  const [mode, setModeState] = useState<ThemeMode>("system");
  const [themeKey, setThemeKey] = useState(getThemeKey);
  const system = useSystemScheme();
  const colorScheme: ColorScheme = mode === "system" ? (system === "dark" ? "dark" : "light") : mode;

  const applyScheme = useCallback((scheme: ColorScheme) => {
    setActiveWanasScheme(scheme);
    nativewindColorScheme.set(scheme);
    // على أندرويد Appearance.setColorScheme بيغيّر وضع الواجهة، وتغيير الوضع
    // بيعيد إنشاء الـActivity (التطبيق يطلع تاني). فبنناديها بس لو الوضع مختلف فعلاً.
    try {
      if (modeRef.current === "system") Appearance.setColorScheme?.("unspecified" as never); // null بيعمل NPE في أندرويد (AppearanceModule non-null)
      else if (Appearance.getColorScheme() !== scheme) Appearance.setColorScheme?.(scheme);
    } catch {
      /* الثيم يفضل شغال للجلسة الحالية */
    }
    if (typeof document !== "undefined") {
      const root = document.documentElement;
      root.dataset.theme = scheme;
      root.classList.toggle("dark", scheme === "dark");
      root.style.colorScheme = scheme;
      const palette = SchemeColors[scheme];
      const brand = brandPalette[scheme];
      Object.entries(palette).forEach(([token, value]) => {
        root.style.setProperty(`--color-${token}`, value);
      });
      root.style.setProperty("--wanas-surface-2", scheme === "dark" ? "#1B1B22" : "#E9E9EE");
      root.style.setProperty("--wanas-gold-text", brand.goldText);
      root.style.setProperty("--wanas-gold", brand.gold);
      root.style.setProperty("--wanas-gold-soft", brand.goldSoft);
      root.style.setProperty("--wanas-red", brand.red);
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      themeMeta?.setAttribute("content", palette.background);
      document.body.style.backgroundColor = palette.background;
    }
  }, []);

  useEffect(() => subscribePalette(() => setThemeKey(getThemeKey())), []);

  const setThemeMode = useCallback((m: ThemeMode) => {
    modeRef.current = m;
    setModeState(m);
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem("wanas-color-scheme", m);
      else void SecureStore.setItemAsync("wanas-color-scheme", m).catch(() => {});
    } catch {
      // الوضع شغال للجلسة الحالية لو التخزين مش متاح.
    }
  }, []);
  const setColorScheme = useCallback((scheme: ColorScheme) => setThemeMode(scheme), [setThemeMode]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const stored = typeof localStorage !== "undefined"
          ? localStorage.getItem("wanas-color-scheme")
          : await SecureStore.getItemAsync("wanas-color-scheme");
        if (alive && (stored === "dark" || stored === "light" || stored === "system")) setThemeMode(stored);
      } catch {
        // نفضل على "حسب الجهاز" لو التخزين مش متاح.
      }
    })();
    return () => { alive = false; };
  }, [setThemeMode]);

  useEffect(() => {
    applyScheme(colorScheme);
  }, [applyScheme, colorScheme]);

  const themeVariables = useMemo(
    () =>
      vars({
        "color-primary": SchemeColors[colorScheme].primary,
        "color-accent-soft": SchemeColors[colorScheme].accentSoft,
        "color-background": SchemeColors[colorScheme].background,
        "color-surface": SchemeColors[colorScheme].surface,
        "color-foreground": SchemeColors[colorScheme].foreground,
        "color-muted": SchemeColors[colorScheme].muted,
        "color-border": SchemeColors[colorScheme].border,
        "color-success": SchemeColors[colorScheme].success,
        "color-warning": SchemeColors[colorScheme].warning,
        "color-error": SchemeColors[colorScheme].error,
      }),
    [colorScheme],
  );

  const value = useMemo(
    () => ({
      colorScheme,
      themeKey,
      mode,
      setColorScheme,
      setThemeMode,
    }),
    [colorScheme, themeKey, mode, setColorScheme, setThemeMode],
  );

  return (
    <ThemeContext.Provider value={value}>
      <View key={colorScheme} style={[{ flex: 1 }, themeVariables]}>{children}</View>
    </ThemeContext.Provider>
  );
}

export function useThemeContext(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useThemeContext must be used within ThemeProvider");
  }
  return ctx;
}
