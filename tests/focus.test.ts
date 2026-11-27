import { describe, expect, it, vi } from "vitest";
vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("expo-notifications", () => ({ SchedulableTriggerInputTypes: { DATE: "date" } }));
import { inNightSchedule, prayerSilenceAt, type PrayerCfg } from "../lib/focus";
import { ramadanGreeting, ramadanInfo, ramadanTimes, RAMADAN_DEFAULTS } from "../lib/ramadan";
import { prayerTimes, cityTzOffset } from "../lib/prayer";

const cfg: PrayerCfg = { enabled: true, lat: 30.0444, lng: 31.2357, method: "egyptian", hanafi: false, country: "مصر", quietMinutes: 15, prayers: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true }, fetchedAt: 0 };

describe("prayer silence window", () => {
  const day = new Date("2026-11-27T12:00:00Z");
  const t = prayerTimes(day, cfg.lat, cfg.lng, "egyptian", false, cityTzOffset("مصر", day));
  it("is active right after the Dhuhr time and ends after quietMinutes", () => {
    expect(prayerSilenceAt(cfg, new Date(t.dhuhr.getTime() + 60_000)).active).toBe(true);
    expect(prayerSilenceAt(cfg, new Date(t.dhuhr.getTime() + 16 * 60_000)).active).toBe(false);
  });
  it("is not active before the prayer, or when disabled, or for a disabled prayer", () => {
    expect(prayerSilenceAt(cfg, new Date(t.dhuhr.getTime() - 60_000)).active).toBe(false);
    expect(prayerSilenceAt({ ...cfg, enabled: false }, new Date(t.dhuhr.getTime() + 60_000)).active).toBe(false);
    expect(prayerSilenceAt({ ...cfg, prayers: { ...cfg.prayers, dhuhr: false } }, new Date(t.dhuhr.getTime() + 60_000)).active).toBe(false);
  });
});

describe("night schedule", () => {
  it("wraps midnight", () => {
    expect(inNightSchedule("23:00", "07:00", new Date(2026, 10, 27, 23, 30))).toBe(true);
    expect(inNightSchedule("23:00", "07:00", new Date(2026, 10, 27, 3, 0))).toBe(true);
    expect(inNightSchedule("23:00", "07:00", new Date(2026, 10, 27, 12, 0))).toBe(false);
  });
});

describe("ramadan", () => {
  it("detects Ramadan 2027 (about 8 Feb to 9 Mar) and not Nov 2026", () => {
    expect(ramadanInfo(new Date("2026-11-27T10:00:00Z")).active).toBe(false);
    expect(ramadanInfo(new Date("2027-02-20T10:00:00Z")).active).toBe(true);
    expect(ramadanInfo(new Date("2027-04-01T10:00:00Z")).active).toBe(false);
  });
  it("greeting + times", () => {
    const i = ramadanInfo(new Date("2027-02-20T10:00:00Z"));
    expect(ramadanGreeting(i, "علي")).toContain("رمضان كريم");
    const d = new Date("2027-02-20T10:00:00Z");
    const t = ramadanTimes(d, cfg.lat, cfg.lng, "مصر", "egyptian", false, RAMADAN_DEFAULTS);
    expect(t.iftar.getTime()).toBeGreaterThan(t.suhoor.getTime());
    expect(t.suhoorRemind.getTime()).toBe(t.suhoor.getTime() - 45 * 60000);
  });
});
