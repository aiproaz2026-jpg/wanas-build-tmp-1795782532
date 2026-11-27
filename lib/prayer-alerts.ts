import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { PRAYERS, type PrayerKey, type PrayerTimes } from "@/lib/prayer";

/** قناة أندرويد خاصة بتنبيه الصلاة — بصوت ونس (notify.wav) مش صوت النظام الافتراضي. */
export const PRAYER_CHANNEL = "wanas-prayer";
const SOUND_FILE = "notify.wav";
const DATA_KIND = "prayer-alert";

/** يتأكد إن قناة تنبيه الصلاة موجودة بصوت ونس. */
export async function ensurePrayerChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    await Notifications.setNotificationChannelAsync(PRAYER_CHANNEL, {
      name: "تنبيه الصلاة",
      description: "تنبيه بمواقيت الصلاة بصوت ونس",
      importance: Notifications.AndroidImportance.HIGH,
      sound: SOUND_FILE,
      vibrationPattern: [0, 250, 180, 250],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: false,
    });
  } catch {
    // القناة اختيارية — التنبيه هيشتغل بصوت النظام لو الإنشاء فشل
  }
}

/** يلغي كل تنبيهات الصلاة المجدولة قبل إعادة الجدولة. */
export async function cancelPrayerAlerts(): Promise<void> {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((n) => (n.content?.data as { kind?: string } | null)?.kind === DATA_KIND)
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    );
  } catch {
    // مفيش جدولة أو الإذن مش متاح
  }
}

type ScheduleArgs = {
  /** مواقيت اليوم الحالي */
  today: PrayerTimes;
  /** مواقيت بكرة (اختياري — لولا كده التنبيهات بتتجدول كل مرة يفتح التطبيق) */
  tomorrow?: PrayerTimes;
  enabled: Record<PrayerKey, boolean>;
};

/**
 * يجدول تنبيهات الصلاة بصوت ونس.
 * كل تنبيه بيتبعت في وقته المحلي على الجهاز، والمواقيت محسوبة فلكيًا من `lib/prayer.ts`.
 */
export async function schedulePrayerAlerts({ today, tomorrow, enabled }: ScheduleArgs): Promise<number> {
  await ensurePrayerChannel();
  await cancelPrayerAlerts();

  const now = Date.now();
  const days: PrayerTimes[] = tomorrow ? [today, tomorrow] : [today];
  let scheduled = 0;

  for (const times of days) {
    for (const p of PRAYERS) {
      if (!enabled[p.key]) continue;
      const at = times[p.key];
      if (!at || at.getTime() <= now + 30_000) continue;
      try {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: `حان وقت ${p.label} ${p.emoji}`,
            body: "خد لحظة هدوء مع ونس — الله أكبر.",
            sound: SOUND_FILE,
            data: { kind: DATA_KIND, prayer: p.key },
            ...(Platform.OS === "android" ? { channelId: PRAYER_CHANNEL } : {}),
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: at,
            ...(Platform.OS === "android" ? { channelId: PRAYER_CHANNEL } : {}),
          },
        });
        scheduled += 1;
      } catch {
        // تنبيه واحد فشل ما يوقفش الباقي
      }
    }
  }
  return scheduled;
}

/** كام تنبيه صلاة مجدول دلوقتي (للعرض في الشاشة). */
export async function countPrayerAlerts(): Promise<number> {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    return scheduled.filter((n) => (n.content?.data as { kind?: string } | null)?.kind === DATA_KIND).length;
  } catch {
    return 0;
  }
}
