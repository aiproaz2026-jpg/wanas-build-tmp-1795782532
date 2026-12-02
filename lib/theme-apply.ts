/**
 * ربط ثيمات الونسة الخمسة بنظام ألوان التطبيق.
 * الفكرة: التطبيق كله بيقرأ ألوانه من `colors` (constants/wanas) اللي بيقرأ من
 * brandPalette[scheme]. هنا بنحط «طبقة» ألوان الثيم المختار فوق الوضع الفاتح/الداكن،
 * فأي شاشة موجودة أو جديدة بتاخد الثيم من غير ما تتعدل واحدة واحدة.
 * التبويب اللي ليه Override بياخد ثيمه وقت ما يكون هو المعروض.
 */
import { useEffect } from "react";
import { usePathname } from "expo-router";
import type { ChatTheme } from "@/lib/chat-themes";
import { setActiveWanasPalette } from "@/lib/theme-runtime";
import { loadThemeScope, resolveTabTheme, subscribeThemeScope, type ThemeTab } from "@/lib/theme-scope";

export function applyChatTheme(theme: ChatTheme) {
  setActiveWanasPalette({
    background: theme.bg,
    surface: theme.surface,
    surface2: theme.surface2,
    border: theme.border,
    text: theme.text,
    muted: theme.muted,
    gold: theme.accent,
    goldText: theme.accent,
    goldSoft: theme.accentSoft,
  });
}

export function applyTabTheme(tab: ThemeTab) {
  applyChatTheme(resolveTabTheme(tab));
}

/** أي مسار بيتبع أنهي تبويب في الثيم */
export function tabForPath(path: string): ThemeTab {
  const p = path || "/";
  if (p.startsWith("/chat/")) return "chat";
  if (p.startsWith("/video")) return "video";
  if (p.startsWith("/councils") || p.startsWith("/majlis")) return "majalis";
  if (p.startsWith("/messages")) return "messages";
  if (p.startsWith("/profile")) return "profile";
  return "home";
}

/**
 * مكوّن صامت جوه الـThemeProvider: بيحمّل الاختيارات المحفوظة، وبيطبّق ثيم
 * التبويب الحالي، وبيعيد التطبيق كل ما المستخدم يغيّر الثيم من الإعدادات.
 */
export function ThemeScopeBridge() {
  const pathname = usePathname();
  const tab = tabForPath(pathname ?? "/");

  useEffect(() => {
    let alive = true;
    void loadThemeScope().then(() => {
      if (alive) applyTabTheme(tabForPath(pathname ?? "/"));
    });
    return () => {
      alive = false;
    };
    // مرة واحدة عند التشغيل — التغييرات بعد كده بتيجي من subscribeThemeScope
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    applyTabTheme(tab);
  }, [tab]);

  useEffect(() => subscribeThemeScope(() => applyTabTheme(tabForPath(pathname ?? "/"))), [pathname]);

  return null;
}
