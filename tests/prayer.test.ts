import { describe, expect, it } from "vitest";
import { cityTzOffset, formatClock, nextPrayerRolling, prayerTimes, type PrayerKey } from "../lib/prayer";

const ALL: Record<PrayerKey, boolean> = { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true };
const CAIRO = { lat: 30.0444, lng: 31.2357 };

function at(iso: string) {
  const now = new Date(iso);
  const tz = cityTzOffset("مصر", now);
  const today = prayerTimes(now, CAIRO.lat, CAIRO.lng, "egyptian", false, tz);
  const tomorrow = prayerTimes(new Date(now.getTime() + 86400000), CAIRO.lat, CAIRO.lng, "egyptian", false, tz);
  return { now, tz, today, tomorrow };
}

describe("prayer times (Cairo, 27 Nov 2026, UTC+2)", () => {
  it("times fall on the correct calendar day and clock", () => {
    const { today, tz } = at("2026-11-27T12:00:00Z");
    expect(today.fajr.toISOString().slice(0, 10)).toBe("2026-11-27");
    expect(today.isha.toISOString().slice(0, 10)).toBe("2026-11-27");
    expect(formatClock(today.fajr, tz)).toBe("4:58 ص");
    expect(formatClock(today.dhuhr, tz)).toBe("11:43 ص");
    expect(formatClock(today.maghrib, tz)).toBe("4:55 م");
  });

  it.each([
    ["2026-11-27T00:30:00Z", "fajr", false], // 02:30 Cairo
    ["2026-11-27T03:30:00Z", "dhuhr", false], // 05:30
    ["2026-11-27T10:00:00Z", "asr", false], // 12:00
    ["2026-11-27T12:40:00Z", "maghrib", false], // 14:40
    ["2026-11-27T14:46:26Z", "maghrib", false], // 16:46 (the reported bug)
    ["2026-11-27T15:30:00Z", "isha", false], // 17:30
    ["2026-11-27T17:00:00Z", "fajr", true], // 19:00 after Isha -> tomorrow's Fajr
  ])("at %s the next prayer is %s (tomorrow=%s)", (iso, key, tomorrow) => {
    const { now, today, tomorrow: tmr } = at(iso);
    const next = nextPrayerRolling(today, tmr, ALL, now);
    expect(next?.key).toBe(key);
    expect(next?.isTomorrow).toBe(tomorrow);
    expect(next!.at.getTime()).toBeGreaterThan(now.getTime());
  });

  it("skips disabled prayers", () => {
    const { now, today, tomorrow } = at("2026-11-27T14:46:26Z");
    expect(nextPrayerRolling(today, tomorrow, { ...ALL, maghrib: false }, now)?.key).toBe("isha");
  });

  it("alerts use the same times: today's prayers are in the past/future consistently", () => {
    const { today, tomorrow } = at("2026-11-27T12:00:00Z");
    expect(tomorrow.fajr.getTime() - today.fajr.getTime()).toBeGreaterThan(23.9 * 3600000);
    expect(tomorrow.fajr.getTime() - today.fajr.getTime()).toBeLessThan(24.1 * 3600000);
  });
});
