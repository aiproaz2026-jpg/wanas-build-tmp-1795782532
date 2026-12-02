/**
 * نطاق الثيم: ثيم عام للتطبيق + إمكانية تخصيص تبويب معيّن بثيم مختلف.
 * كل اختيار بيتحفظ على الجهاز، وكل تبويب افتراضيًا «زي العام».
 * lib/chat-themes.ts فيه تعريف الثيمات نفسها؛ الملف ده بيحكم مين بياخد أنهي ثيم.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { CHAT_THEMES, DEFAULT_CHAT_THEME, isChatThemeId, type ChatTheme, type ChatThemeId } from "@/lib/chat-themes";

export type ThemeTab = "home" | "video" | "majalis" | "messages" | "chat" | "profile";
export const THEME_TABS: { key: ThemeTab; label: string }[] = [
  { key: "home", label: "الرئيسية" },
  { key: "video", label: "فيديو" },
  { key: "majalis", label: "المجالس" },
  { key: "messages", label: "الرسائل" },
  { key: "chat", label: "المحادثة" },
  { key: "profile", label: "الملف" },
];

export type ThemeScopeState = {
  global: ChatThemeId;
  /** "global" = يتبع ثيم التطبيق */
  overrides: Partial<Record<ThemeTab, ChatThemeId | "global">>;
};

const KEY = "wanas-theme-scope-v1";
const DEFAULT_STATE: ThemeScopeState = { global: DEFAULT_CHAT_THEME, overrides: {} };

let state: ThemeScopeState = DEFAULT_STATE;
const listeners = new Set<(s: ThemeScopeState) => void>();

/** اشتراك بسيط لأي طبقة برة React (زي ربط الألوان بالتطبيق) */
export function subscribeThemeScope(fn: (s: ThemeScopeState) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getThemeScope(): ThemeScopeState {
  return state;
}

export function resolveTabTheme(tab: ThemeTab): ChatTheme {
  const pick = state.overrides[tab];
  const id = pick && pick !== "global" ? pick : state.global;
  return CHAT_THEMES[id] ?? CHAT_THEMES[DEFAULT_CHAT_THEME];
}

export async function loadThemeScope(): Promise<ThemeScopeState> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ThemeScopeState>;
      const global = isChatThemeId(parsed.global) ? parsed.global : DEFAULT_CHAT_THEME;
      const overrides: ThemeScopeState["overrides"] = {};
      for (const t of THEME_TABS) {
        const v = parsed.overrides?.[t.key];
        if (v === "global" || isChatThemeId(v)) overrides[t.key] = v;
      }
      state = { global, overrides };
    }
  } catch {
    /* يفضل الافتراضي */
  }
  listeners.forEach((l) => l(state));
  return state;
}

async function persist(next: ThemeScopeState) {
  state = next;
  listeners.forEach((l) => l(next));
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* شغال للجلسة */
  }
}

export async function setGlobalTheme(id: ChatThemeId) {
  await persist({ ...state, global: id });
}

export async function setTabTheme(tab: ThemeTab, id: ChatThemeId | "global") {
  const overrides = { ...state.overrides };
  if (id === "global") delete overrides[tab];
  else overrides[tab] = id;
  await persist({ ...state, overrides });
}

/** الثيم العام + دوال التغيير */
export function useGlobalTheme(): { theme: ChatTheme; themeId: ChatThemeId; setGlobal: (id: ChatThemeId) => void; overrides: ThemeScopeState["overrides"] } {
  const [s, setS] = useState<ThemeScopeState>(state);
  useEffect(() => {
    listeners.add(setS);
    if (state === DEFAULT_STATE) void loadThemeScope();
    return () => {
      listeners.delete(setS);
    };
  }, []);
  return { theme: CHAT_THEMES[s.global] ?? CHAT_THEMES[DEFAULT_CHAT_THEME], themeId: s.global, setGlobal: (id) => void setGlobalTheme(id), overrides: s.overrides };
}

/** ثيم تبويب معيّن — بيرجع العام لو مفيش تخصيص */
export function useTabTheme(tab: ThemeTab): { theme: ChatTheme; themeId: ChatThemeId; override: ChatThemeId | "global"; setTab: (id: ChatThemeId | "global") => void } {
  const [s, setS] = useState<ThemeScopeState>(state);
  useEffect(() => {
    listeners.add(setS);
    if (state === DEFAULT_STATE) void loadThemeScope();
    return () => {
      listeners.delete(setS);
    };
  }, []);
  const override = s.overrides[tab] ?? "global";
  const id = override === "global" ? s.global : override;
  return {
    theme: CHAT_THEMES[id] ?? CHAT_THEMES[DEFAULT_CHAT_THEME],
    themeId: id,
    override,
    setTab: (next) => void setTabTheme(tab, next),
  };
}
