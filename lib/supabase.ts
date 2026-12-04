import "react-native-url-polyfill/auto";
import { createClient } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { AppState, Platform } from "react-native";
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createResilientStorage } from "@/lib/auth-storage";
import { withRefreshGuard } from "@/lib/auth-fetch";
import { withEdgeReads } from "@/lib/edge-reads";
import { withFnRouter } from "@/lib/edge";

const extra = Constants.expoConfig?.extra as { supabaseUrl?: string; supabaseAnonKey?: string } | undefined;
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || extra?.supabaseUrl || "";
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || extra?.supabaseAnonKey || "";

const isBrowser = typeof window !== "undefined" && typeof window.localStorage !== "undefined";

const noopStorage = {
  getItem: async (_key: string) => null,
  setItem: async (_key: string, _value: string) => {},
  removeItem: async (_key: string) => {},
};

const ExpoSecureStoreAdapter =
  !isBrowser && Platform.OS !== "web"
    ? {
        getItem: (key: string) => SecureStore.getItemAsync(key),
        setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
        removeItem: (key: string) => SecureStore.deleteItemAsync(key),
      }
    : isBrowser
      ? {
          getItem: async (key: string) => window.localStorage.getItem(key),
          setItem: async (key: string, value: string) => window.localStorage.setItem(key, value),
          removeItem: async (key: string) => window.localStorage.removeItem(key),
        }
      : noopStorage;

/** نفس المفتاح الافتراضي اللي supabase-js كان بيستخدمه (عشان محدش يتطلّع عند التحديث). */
export const AUTH_STORAGE_KEY = `sb-${(() => { try { return new URL(supabaseUrl).hostname.split(".")[0]; } catch { return "supabase"; } })()}-auth-token`;

/** تخزين أساسي + نسخة احتياطية: عطل قراءة مؤقت مايطلّعش المستخدم. */
export const authStorage = createResilientStorage(ExpoSecureStoreAdapter, AsyncStorage);

/** true بس لما المستخدم هو اللي ضغط خروج (أو الخروج من كل الأجهزة). أي SIGNED_OUT تاني مش بنعتبره خروج مقصود. */
let userInitiatedSignOut = false;
export const wasUserInitiatedSignOut = () => userInitiatedSignOut;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: withFnRouter(withEdgeReads(withRefreshGuard((...a: Parameters<typeof fetch>) => fetch(...a)), supabaseUrl), supabaseUrl, supabaseAnonKey) },
  auth: {
    storage: authStorage,
    // لازم autoRefreshToken شغال على الموبايل كمان، وإلا الجلسة بتنتهي بصمت بعد ساعة
    // والمستخدم بيتهيّأله إن التطبيق قفل/اتصرف غلط.
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

const rawSignOut = supabase.auth.signOut.bind(supabase.auth);
supabase.auth.signOut = (async (...args: Parameters<typeof rawSignOut>) => {
  const scope = (args[0] as { scope?: string } | undefined)?.scope;
  if (scope !== "others") userInitiatedSignOut = true;
  try {
    const res = await rawSignOut(...args);
    // offline/5xx: supabase-js keeps the local session. User asked to leave, so force a local sign out.
    if (res?.error && scope !== "others") return await rawSignOut({ scope: "local" });
    return res;
  } finally {
    // نسيب العلم لحد ما أحداث الخروج توصل، وبعدين نصفّره عشان تسجيل دخول جديد يبدأ نضيف.
    setTimeout(() => { userInitiatedSignOut = false; }, 2000);
  }
}) as typeof supabase.auth.signOut;

// Supabase بيوصي بتشغيل/إيقاف تجديد التوكن مع حالة التطبيق على React Native.
if (Platform.OS !== "web" && typeof AppState !== "undefined") {
  AppState.addEventListener("change", (state) => {
    if (state === "active") {
      void supabase.auth.startAutoRefresh().catch(() => {});
    } else {
      void supabase.auth.stopAutoRefresh().catch(() => {});
    }
  });
}

/** رابط المشروع (من .env أو من app.config.ts) — استخدمه بدل process.env مباشرة عشان يشتغل في نسخة الـ APK. */
export const SUPABASE_URL = supabaseUrl;
export const SUPABASE_ANON_KEY = supabaseAnonKey;

export const supabaseConfigStatus = {
  hasUrl: !!supabaseUrl,
  hasAnonKey: !!supabaseAnonKey,
};
