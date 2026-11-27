import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { supabase } from "./supabase";
import {
  cityTzOffset, isQuietNow, prayerTimes,
  type MethodKey, type PrayerKey,
} from "./prayer";

/**
 * هدوء ونس: بيجمع 3 مصادر تكتم الصوت والبانر: (1) الوضع الهادئ اليدوي (القمر)،
 * (2) جدول الهدوء الليلي، (3) هدوء الصلاة (دقائق بعد كل أذان). كله بيتحسب على الجهاز
 * أوفلاين (lib/prayer.ts، الهيئة المصرية العامة للمساحة افتراضيًا). السيرفر عنده نسخة
 * من نفس الحساب في push-drain للإشعارات اللي بتوصل والتطبيق مقفول.
 */
export const QUIET_CHANNEL = "wanas-quiet";
const CFG_KEY = "wanas.focus.prayercfg";
const MANUAL_KEY = "wanas:quiet"; // نفس مفتاح lib/reactions.ts
const SCHEDULE_KEY = "wanas.quiet.schedule"; // نفس مفتاح app/quiet-mode.tsx (SecureStore)
const CFG_MAX_AGE = 3 * 3600 * 1000;

const METHOD_BY_ID: Record<number, MethodKey> = { 5: "egyptian", 3: "mwl", 4: "umm_al_qura", 2: "isna", 1: "karachi", 16: "dubai" };
const ALL: Record<PrayerKey, boolean> = { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true };

export type PrayerCfg = {
  enabled: boolean; lat: number; lng: number; method: MethodKey; hanafi: boolean;
  country: string; quietMinutes: number; prayers: Record<PrayerKey, boolean>; fetchedAt: number;
};

/** هل الوقت الحالي جوه نافذة هدوء الصلاة؟ دالة صافية (متختبرة في tests/focus.test.ts). */
export function prayerSilenceAt(cfg: PrayerCfg | null, now: Date): { active: boolean; key?: PrayerKey; endsAt?: Date } {
  if (!cfg?.enabled) return { active: false };
  const tz = cityTzOffset(cfg.country, now);
  // نفحص بتاع النهاردة وبتاع امبارح (عشان نافذة العشاء بعد نص الليل)
  for (const d of [now, new Date(now.getTime() - 86400000)]) {
    const times = prayerTimes(d, cfg.lat, cfg.lng, cfg.method, cfg.hanafi, tz);
    const r = isQuietNow(times, { ...ALL, ...cfg.prayers }, cfg.quietMinutes, now);
    if (r.active) return r;
  }
  return { active: false };
}

/** جدول الهدوء الليلي "HH:MM" → "HH:MM" (بيعدّي نص الليل). */
export function inNightSchedule(from: string, to: string, now: Date): boolean {
  const mins = (v: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(v); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
  const f = mins(from), t = mins(to), n = now.getHours() * 60 + now.getMinutes();
  if (Number.isNaN(f) || Number.isNaN(t) || f === t) return false;
  return f < t ? n >= f && n < t : n >= f || n < t;
}

async function loadPrayerCfg(): Promise<PrayerCfg | null> {
  try {
    const raw = await AsyncStorage.getItem(CFG_KEY);
    const cached = raw ? (JSON.parse(raw) as PrayerCfg) : null;
    if (cached && Date.now() - cached.fetchedAt < CFG_MAX_AGE) return cached;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return cached;
    const { data } = await supabase.from("prayer_settings").select("*").eq("user_id", auth.user.id).maybeSingle();
    if (!data) return cached;
    const cfg: PrayerCfg = {
      enabled: !!data.enabled, lat: Number(data.latitude ?? 30.0444), lng: Number(data.longitude ?? 31.2357),
      method: METHOD_BY_ID[Number(data.method)] ?? "egyptian", hanafi: Number(data.asr_madhab) === 1,
      country: String(typeof data.timezone === "string" && data.timezone.includes("/") ? data.timezone : (data.country ?? "مصر")), quietMinutes: Number(data.quiet_minutes ?? 15),
      prayers: { ...ALL, ...(data.prayers ?? {}) }, fetchedAt: Date.now(),
    };
    await AsyncStorage.setItem(CFG_KEY, JSON.stringify(cfg));
    return cfg;
  } catch {
    return null;
  }
}

/** بعد تعديل إعدادات الصلاة نمسح الكاش عشان القاعدة الجديدة تتطبق فورًا. */
export async function refreshFocusConfig(): Promise<void> {
  await AsyncStorage.removeItem(CFG_KEY).catch(() => undefined);
}

export async function isManualQuiet(): Promise<boolean> {
  return (await AsyncStorage.getItem(MANUAL_KEY).catch(() => null)) === "1";
}

export type SilenceReason = "manual" | "night" | "prayer";
export async function silenceReasonNow(now: Date = new Date()): Promise<SilenceReason | null> {
  if (await isManualQuiet()) return "manual";
  try {
    const SecureStore = await import("expo-secure-store");
    const raw = await SecureStore.getItemAsync(SCHEDULE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { quiet_from: string; quiet_to: string; schedule_enabled: boolean };
      if (p.schedule_enabled && inNightSchedule(p.quiet_from, p.quiet_to, now)) return "night";
    }
  } catch { /* الجدول اختياري */ }
  const cfg = await loadPrayerCfg();
  return prayerSilenceAt(cfg, now).active ? "prayer" : null;
}

let channelReady = false;
/** قناة أندرويد صامتة: الإشعار يوصل للقايمة من غير صوت ولا اهتزاز. */
export async function ensureQuietChannel(): Promise<void> {
  if (channelReady || Platform.OS !== "android") return;
  channelReady = true;
  try {
    const N = await import("expo-notifications");
    await N.setNotificationChannelAsync(QUIET_CHANNEL, {
      name: "وقت الهدوء", importance: N.AndroidImportance.LOW, sound: null, vibrationPattern: [0], enableVibrate: false,
    });
  } catch { /* اختياري */ }
}

/** يشغّل/يطفي الوضع الهادئ اليدوي (نفس المفتاح اللي بيقراه silenceReasonNow). */
export async function setManualQuiet(on: boolean): Promise<void> {
  if (on) await AsyncStorage.setItem(MANUAL_KEY, "1").catch(() => undefined);
  else await AsyncStorage.removeItem(MANUAL_KEY).catch(() => undefined);
}
