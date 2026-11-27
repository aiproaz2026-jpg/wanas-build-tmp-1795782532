import React from "react";
import { AppIcon } from "@/components/app-icon";
import type { PrayerIconKey } from "@/lib/prayer";

const MAP: Record<PrayerIconKey, string> = {
  "prayer-fajr": "fajr",
  "prayer-dhuhr": "sun",
  "prayer-asr": "cloudsun",
  "prayer-maghrib": "sunset",
  "prayer-isha": "isha",
};

/** أيقونات مواقيت الصلاة بالرسم المميز (lib/icon-art.ts). color مبقاش بيأثر. */
export function PrayerIcon({ name, size = 20 }: { name: PrayerIconKey; size?: number; color?: string }) {
  return <AppIcon name={MAP[name] ?? "moon"} size={size} />;
}
