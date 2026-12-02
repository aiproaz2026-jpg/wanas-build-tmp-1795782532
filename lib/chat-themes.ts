/**
 * ثيمات الونسة — الافتراضي هو تصميم المستخدم (موك ٢ ديسمبر ٢٠٢٦): أسود + ذهبي
 * مع كروت الاختصارات وبانر المساعد المثبت وشبكة المرفقات.
 * الأربعة التانية من ملف الاتجاهات (PDF) — نفس الهوية بتتطبق على الرسائل والمحادثة والمجالس.
 * القاعدة: مفيش تغيير في ترتيب التبويبات ولا في الهيدر — الألوان والأسطح بس.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";

export type ChatThemeId = "gold" | "paper" | "aurora" | "bold" | "emerald";

export type ChatTheme = {
  id: ChatThemeId;
  /** الاسم اللي يظهر في المنتقي */
  name: string;
  /** وصف قصير */
  hint: string;
  dark: boolean;
  bg: string;
  /** تدرّج خلفية (اختياري) — لو موجود بيغلب bg */
  bgGradient?: string[];
  surface: string;
  surface2: string;
  border: string;
  text: string;
  muted: string;
  /** اللون الأساسي (الذهبي في الافتراضي) */
  accent: string;
  /** الكتابة فوق اللون الأساسي */
  accentText: string;
  /** خلفية خفيفة بلمسة اللون الأساسي */
  accentSoft: string;
  bubbleIn: string;
  bubbleInText: string;
  bubbleOut: string;
  bubbleOutGradient?: string[];
  bubbleOutText: string;
  inputBg: string;
  /** نقش خلفية المحادثة */
  pattern: "waves" | "dots" | "arabesque" | "none";
  radius: number;
  /** حدود سميكة (ثيم جريء) */
  outline: number;
};

export const CHAT_THEMES: Record<ChatThemeId, ChatTheme> = {
  gold: {
    id: "gold",
    name: "ونس الذهبي",
    hint: "الافتراضي — أسود وذهبي",
    dark: true,
    bg: "#000000",
    surface: "#121218",
    surface2: "#1B1B22",
    border: "#2B2B35",
    text: "#FFFFFF",
    muted: "#9B9BA8",
    accent: "#F2C85B",
    accentText: "#141414",
    accentSoft: "#2B2616",
    bubbleIn: "#17171D",
    bubbleInText: "#F2F2F5",
    bubbleOut: "#F2C85B",
    bubbleOutGradient: ["#F7DA84", "#E9B93F"],
    bubbleOutText: "#141414",
    inputBg: "#1B1B22",
    pattern: "waves",
    radius: 20,
    outline: 0,
  },
  paper: {
    id: "paper",
    name: "ورقي فاتح",
    hint: "هدوء وطابع مجلات",
    dark: false,
    bg: "#F1EDE3",
    surface: "#FFFDF7",
    surface2: "#E6DFD0",
    border: "#D9D1C0",
    text: "#2A2620",
    muted: "#8A8378",
    accent: "#2F5D4B",
    accentText: "#F4F7F4",
    accentSoft: "#EFE9DC",
    bubbleIn: "#FFFDF7",
    bubbleInText: "#2A2620",
    bubbleOut: "#2F5D4B",
    bubbleOutText: "#F4F7F4",
    inputBg: "#FFFDF7",
    pattern: "none",
    radius: 18,
    outline: 0,
  },
  aurora: {
    id: "aurora",
    name: "أورورا زجاجي",
    hint: "ألوان متدرجة وطبقات شفافة",
    dark: true,
    bg: "#2A1A4F",
    bgGradient: ["#3A1F6B", "#5B2A6B", "#1D3F5C"],
    surface: "rgba(255,255,255,0.10)",
    surface2: "rgba(255,255,255,0.16)",
    border: "rgba(255,255,255,0.18)",
    text: "#FFFFFF",
    muted: "rgba(255,255,255,0.72)",
    accent: "#FFFFFF",
    accentText: "#2B1B4D",
    accentSoft: "rgba(255,255,255,0.16)",
    bubbleIn: "rgba(255,255,255,0.16)",
    bubbleInText: "#FFFFFF",
    bubbleOut: "#6D5CE0",
    bubbleOutGradient: ["#C86AD0", "#6D5CE0"],
    bubbleOutText: "#FFFFFF",
    inputBg: "rgba(255,255,255,0.16)",
    pattern: "dots",
    radius: 20,
    outline: 0,
  },
  bold: {
    id: "bold",
    name: "جريء ومرح",
    hint: "حدود سميكة وألوان صريحة",
    dark: false,
    bg: "#F7F1DC",
    surface: "#FFFFFF",
    surface2: "#FDF3D8",
    border: "#17140F",
    text: "#17140F",
    muted: "#6B6555",
    accent: "#F0C24A",
    accentText: "#17140F",
    accentSoft: "#FDF3D8",
    bubbleIn: "#FFFFFF",
    bubbleInText: "#17140F",
    bubbleOut: "#EF8FC0",
    bubbleOutText: "#17140F",
    inputBg: "#FFFFFF",
    pattern: "none",
    radius: 18,
    outline: 2.5,
  },
  emerald: {
    id: "emerald",
    name: "زخرفة زمردية",
    hint: "أخضر ونحاسي بهوية عربية",
    dark: true,
    bg: "#0B2B24",
    surface: "#123A30",
    surface2: "#164236",
    border: "rgba(217,163,74,0.35)",
    text: "#F1E7CF",
    muted: "#9FB3A8",
    accent: "#D9A34A",
    accentText: "#0B2B24",
    accentSoft: "#164236",
    bubbleIn: "#123A30",
    bubbleInText: "#F1E7CF",
    bubbleOut: "#F1E7CF",
    bubbleOutText: "#0B2B24",
    inputBg: "#123A30",
    pattern: "arabesque",
    radius: 16,
    outline: 0,
  },
};

export const CHAT_THEME_ORDER: ChatThemeId[] = ["gold", "paper", "aurora", "bold", "emerald"];
export const DEFAULT_CHAT_THEME: ChatThemeId = "gold";

const KEY = "wanas-chat-theme";

export function isChatThemeId(v: unknown): v is ChatThemeId {
  return typeof v === "string" && (CHAT_THEME_ORDER as string[]).includes(v);
}

let cached: ChatThemeId = DEFAULT_CHAT_THEME;
const listeners = new Set<(id: ChatThemeId) => void>();

export function getChatThemeId(): ChatThemeId {
  return cached;
}

export function getChatTheme(): ChatTheme {
  return CHAT_THEMES[cached];
}

export async function loadChatTheme(): Promise<ChatThemeId> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (isChatThemeId(raw)) cached = raw;
  } catch {
    /* التخزين مش متاح — الافتراضي */
  }
  listeners.forEach((l) => l(cached));
  return cached;
}

export async function setChatTheme(id: ChatThemeId): Promise<void> {
  cached = id;
  listeners.forEach((l) => l(id));
  try {
    await AsyncStorage.setItem(KEY, id);
  } catch {
    /* يفضل شغال للجلسة */
  }
}

/** هوك: بيرجع الثيم الحالي ودالة التغيير، وبيتحدّث مع أي تغيير في أي شاشة. */
export function useChatTheme(): { theme: ChatTheme; themeId: ChatThemeId; setTheme: (id: ChatThemeId) => void } {
  const [id, setId] = useState<ChatThemeId>(cached);
  useEffect(() => {
    listeners.add(setId);
    if (cached === DEFAULT_CHAT_THEME) void loadChatTheme();
    return () => {
      listeners.delete(setId);
    };
  }, []);
  return { theme: CHAT_THEMES[id], themeId: id, setTheme: (next) => void setChatTheme(next) };
}
