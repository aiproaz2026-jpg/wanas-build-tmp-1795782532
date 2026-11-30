import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export type LiveNow = { id: string; host_id: string; title: string; name: string; avatar: string | null };

const FRESH_MS = 90_000;

/** قائمة البثوث المباشرة دلوقتي (المضيف لسه بيبعت نبض). RLS بتفلتر اللي المستخدم يقدر يشوفه. */
export async function fetchLiveNow(): Promise<LiveNow[]> {
  const since = new Date(Date.now() - FRESH_MS).toISOString();
  const { data } = await supabase.from("live_sessions").select("id, host_id, title").eq("status", "live").gt("heartbeat_at", since).order("started_at", { ascending: false }).limit(20);
  const rows = (data ?? []) as { id: string; host_id: string; title: string }[];
  if (!rows.length) return [];
  const { data: ps } = await supabase.from("profiles").select("id, username, display_name, avatar_url").in("id", rows.map((r) => r.host_id));
  const by = new Map(((ps ?? []) as { id: string; username: string | null; display_name: string | null; avatar_url: string | null }[]).map((p) => [p.id, p]));
  return rows.map((r) => { const p = by.get(r.host_id); return { ...r, name: p?.display_name ?? p?.username ?? "ونس", avatar: p?.avatar_url ?? null }; });
}

/** هوك: البثوث الشغالة دلوقتي، بيتحدّث كل ٢٠ ثانية وبيتحدّث فورًا مع أي تغيير في الجدول. */
export function useLiveNow(): LiveNow[] {
  const [list, setList] = useState<LiveNow[]>([]);
  const load = useCallback(() => { void fetchLiveNow().then(setList, () => undefined); }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 20_000);
    const ch = supabase.channel("live-now-" + Math.random().toString(36).slice(2, 8))
      .on("postgres_changes", { event: "*", schema: "public", table: "live_sessions" }, load)
      .subscribe();
    return () => { clearInterval(t); void supabase.removeChannel(ch); };
  }, [load]);
  return list;
}
