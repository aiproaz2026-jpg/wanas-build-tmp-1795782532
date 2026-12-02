import { useEffect, useState } from "react";
import Constants from "expo-constants";
import { supabase } from "@/lib/supabase";

export type ReleaseRow = { version: string; size_mb: number; notes: string | string[] | null; apk_url: string | null; mandatory: boolean };

export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((x) => parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

export const installedVersion = () => Constants.expoConfig?.version ?? "1.0.0";

/** آخر إصدار منشور، أو null لو مفيش/النت واقع. */
export async function fetchLatestRelease(): Promise<ReleaseRow | null> {
  try {
    const { data, error } = await supabase.from("app_releases").select("version, size_mb, notes, apk_url, mandatory").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error || !data) return null;
    return data as ReleaseRow;
  } catch { return null; }
}

export function useUpdateAvailable(): ReleaseRow | null {
  const [rel, setRel] = useState<ReleaseRow | null>(null);
  useEffect(() => {
    let live = true;
    void fetchLatestRelease().then((r) => { if (live && r && compareVersions(r.version, installedVersion()) > 0) setRel(r); });
    return () => { live = false; };
  }, []);
  return rel;
}
