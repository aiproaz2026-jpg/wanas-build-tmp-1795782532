import { supabase } from "@/lib/supabase";

export type AppConfig = { withdrawMinEgp: number; minAppVersion: string; updateUrl: string };
const DEFAULTS: AppConfig = { withdrawMinEgp: 200, minAppVersion: "1.0.0", updateUrl: "" };

/** إعدادات من جدول app_config (تتغيّر من Supabase بدون نسخة جديدة). لو الجدول مش موجود بنرجع الافتراضي. */
export async function loadAppConfig(): Promise<AppConfig> {
  try {
    const { data } = await supabase.from("app_config").select("key, value");
    const m = Object.fromEntries((data ?? []).map((r) => [r.key as string, r.value]));
    return {
      withdrawMinEgp: Number(m.withdraw_min_egp ?? DEFAULTS.withdrawMinEgp) || DEFAULTS.withdrawMinEgp,
      minAppVersion: String(m.min_app_version ?? DEFAULTS.minAppVersion),
      updateUrl: String(m.update_url ?? ""),
    };
  } catch { return DEFAULTS; }
}

/** true لو a < b (مقارنة نسخ x.y.z). */
export function versionLess(a: string, b: string): boolean {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0), pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) { if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0); }
  return false;
}
