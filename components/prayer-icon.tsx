import React from "react";
import Svg, { Circle, Path } from "react-native-svg";
import { colors } from "@/constants/wanas";
import type { PrayerIconKey } from "@/lib/prayer";

/** Prayer-time line icons (round caps, 1.7 stroke, 24 grid). Replaces emoji. Colour follows the theme unless overridden. */
export function PrayerIcon({ name, size = 20, color }: { name: PrayerIconKey; size?: number; color?: string }) {
  const c = color ?? colors.gold ?? colors.text;
  const p = { stroke: c, strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === "prayer-fajr" && (<><Path {...p} d="M3 18h18" /><Path {...p} d="M6.5 18a5.5 5.5 0 0 1 11 0" /><Path {...p} d="M12 6V3.5M5 9.5 3.4 8M19 9.5 20.6 8" /><Path {...p} d="M8 21h8" /></>)}
      {name === "prayer-dhuhr" && (<><Circle {...p} cx="12" cy="12" r="4" /><Path {...p} d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" /></>)}
      {name === "prayer-asr" && (<><Circle {...p} cx="9" cy="9" r="3.2" /><Path {...p} d="M9 2.8v1.4M2.8 9h1.4M4.6 4.6l1 1M13.4 4.6l-1 1" /><Path {...p} d="M8 20h9.5a3.5 3.5 0 0 0 .2-7 4.8 4.8 0 0 0-9.2 1.2A3 3 0 0 0 8 20Z" /></>)}
      {name === "prayer-maghrib" && (<><Path {...p} d="M3 19h18" /><Path {...p} d="M7 19a5 5 0 0 1 10 0" /><Path {...p} d="M12 7.5v2M5.2 11l1.4 1.2M18.8 11l-1.4 1.2M9 5.5l3 2.2 3-2.2" /></>)}
      {name === "prayer-isha" && (<><Path {...p} d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z" /><Path {...p} d="M17 4v3M15.5 5.5h3" /></>)}
    </Svg>
  );
}
