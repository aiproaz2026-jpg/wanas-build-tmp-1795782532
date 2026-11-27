import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { cityTzOffset, hijriDate, prayerTimes, type MethodKey } from "./prayer";

/**
 * وضع رمضان: كشف الشهر من التقويم الهجري الحسابي (أوفلاين) مع تعديل ±يوم
 * (لأن رؤية الهلال في مصر ممكن تختلف يوم عن الحساب)، وتذكير سحور وإفطار محلي على الجهاز.
 */
export type RamadanCfg = { enabled: boolean; suhoorMin: number; iftarMin: number; dayOffset: -1 | 0 | 1 };
export const RAMADAN_DEFAULTS: RamadanCfg = { enabled: true, suhoorMin: 45, iftarMin: 10, dayOffset: 0 };
const KEY = "wanas.ramadan.cfg";
const KIND = "ramadan";

export async function loadRamadanCfg(): Promise<RamadanCfg> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? { ...RAMADAN_DEFAULTS, ...(JSON.parse(raw) as Partial<RamadanCfg>) } : RAMADAN_DEFAULTS;
  } catch { return RAMADAN_DEFAULTS; }
}
export async function saveRamadanCfg(patch: Partial<RamadanCfg>): Promise<RamadanCfg> {
  const next = { ...(await loadRamadanCfg()), ...patch };
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
  return next;
}

export type RamadanInfo = { active: boolean; day: number; daysLeft: number; label: string };

/** هل التاريخ ده في رمضان؟ (دالة صافية). */
export function ramadanInfo(date: Date, dayOffset: -1 | 0 | 1 = 0): RamadanInfo {
  const shifted = new Date(date.getTime() + dayOffset * 86400000);
  const h = hijriDate(shifted);
  if (h.month !== 9) return { active: false, day: 0, daysLeft: 0, label: h.label };
  return { active: true, day: h.day, daysLeft: Math.max(0, 30 - h.day), label: h.label };
}

export function ramadanGreeting(info: RamadanInfo, name?: string | null): string {
  const who = name ? ` يا ${name}` : "";
  if (!info.active) return "";
  if (info.daysLeft === 0) return `آخر يوم في رمضان${who}، تقبّل الله منا ومنكم 🌙`;
  return `رمضان كريم${who} 🌙 النهارده اليوم ${info.day} من رمضان`;
}

export type RamadanTimes = { suhoor: Date; iftar: Date; suhoorRemind: Date; iftarRemind: Date };
/** السحور = قبل الفجر بـ suhoorMin دقيقة تذكير، والإفطار = المغرب. */
export function ramadanTimes(
  date: Date, lat: number, lng: number, country: string, method: MethodKey, hanafi: boolean, cfg: RamadanCfg,
): RamadanTimes {
  const tz = cityTzOffset(country, date);
  const t = prayerTimes(date, lat, lng, method, hanafi, tz);
  return {
    suhoor: t.fajr, iftar: t.maghrib,
    suhoorRemind: new Date(t.fajr.getTime() - cfg.suhoorMin * 60000),
    iftarRemind: new Date(t.maghrib.getTime() - cfg.iftarMin * 60000),
  };
}

export async function cancelRamadanReminders(): Promise<void> {
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(all.filter((n) => (n.content?.data as { kind?: string } | null)?.kind === KIND)
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
  } catch { /* لا جدولة */ }
}

/** يجدول سحور/إفطار للـ3 أيام الجاية لو إحنا في رمضان (بيتنادى كل ما التطبيق يفتح). */
export async function scheduleRamadanReminders(
  lat: number, lng: number, country: string, method: MethodKey, hanafi: boolean, now: Date = new Date(),
): Promise<number> {
  if (Platform.OS === "web") return 0;
  const cfg = await loadRamadanCfg();
  await cancelRamadanReminders();
  if (!cfg.enabled) return 0;
  let n = 0;
  for (let i = 0; i < 3; i++) {
    const day = new Date(now.getTime() + i * 86400000);
    if (!ramadanInfo(day, cfg.dayOffset).active) continue;
    const t = ramadanTimes(day, lat, lng, country, method, hanafi, cfg);
    const items: Array<[Date, string, string]> = [
      [t.suhoorRemind, "وقت السحور 🌙", `الفجر بعد ${cfg.suhoorMin} دقيقة، قوم تسحّر.`],
      [t.iftarRemind, "قرّب الإفطار 🌙", `المغرب بعد ${cfg.iftarMin} دقايق، تقبّل الله صيامك.`],
    ];
    for (const [at, title, body] of items) {
      if (at.getTime() <= now.getTime() + 30000) continue;
      try {
        await Notifications.scheduleNotificationAsync({
          content: { title, body, sound: "notify.wav", data: { kind: KIND } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
        });
        n += 1;
      } catch { /* واحد فشل ما يوقفش الباقي */ }
    }
  }
  return n;
}
