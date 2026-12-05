import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { onRt } from "@/lib/rt";
import { convsDm } from "@/lib/dm-gw";
import { supabase } from "@/lib/supabase";
import { getLocalReads, isUnreadHere } from "@/lib/local-read";

export type TabBadges = { messages: number; councils: number; video: number };
const ZERO: TabBadges = { messages: 0, councils: 0, video: 0 };
let current: TabBadges = ZERO;
let uidNow: string | null = null;
const listeners = new Set<(b: TabBadges) => void>();
const seenKey = (uid: string, tab: string) => `wanas.tab-seen.${uid}.${tab}`;
const emit = (b: TabBadges) => { current = b; listeners.forEach((f) => f(b)); };

async function seenAt(uid: string, tab: "councils" | "video"): Promise<string> {
  const v = await AsyncStorage.getItem(seenKey(uid, tab)).catch(() => null);
  if (v) return v;
  // أول مرة: نبدأ من دلوقتي عشان ما نطلعش رقم ضخم على حاجات قديمة.
  const now = new Date().toISOString();
  await AsyncStorage.setItem(seenKey(uid, tab), now).catch(() => undefined);
  return now;
}

export async function markTabSeen(tab: "councils" | "video") {
  if (!uidNow) return;
  await AsyncStorage.setItem(seenKey(uidNow, tab), new Date().toISOString()).catch(() => undefined);
  emit({ ...current, [tab]: 0 });
}

export async function refreshTabBadges() {
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user.id ?? null;
    uidNow = uid;
    if (!uid) { emit(ZERO); return; }
    const [cSeen, vSeen, locals] = await Promise.all([seenAt(uid, "councils"), seenAt(uid, "video"), getLocalReads(uid)]);
    const nowIso = new Date().toISOString();
    const [dms, rooms, vids, stories] = await Promise.all([
      supabase.from("direct_messages").select("sender_id, created_at, read_at").eq("recipient_id", uid).is("read_at", null).is("deleted_at", null).order("created_at", { ascending: false }).limit(300),
      supabase.from("majlis_rooms").select("id", { count: "exact", head: true }).gt("created_at", cSeen).is("ended_at", null).neq("host_id", uid),
      supabase.from("posts").select("id", { count: "exact", head: true }).eq("media_type", "video").gt("created_at", vSeen).neq("author_id", uid).is("deleted_at", null),
      supabase.from("stories").select("id", { count: "exact", head: true }).eq("media_type", "video").gt("created_at", vSeen).gt("expires_at", nowIso).neq("user_id", uid).is("deleted_at", null),
    ]);
    const peers = new Set<string>();
    const gwc = await convsDm();
    for (const c of gwc.data?.convs ?? []) {
      if (c.unread > 0 && (!locals[c.peer] || c.last_at > locals[c.peer])) peers.add(c.peer);
    }
    for (const m of (dms.data ?? []) as { sender_id: string; created_at: string; read_at: string | null }[]) {
      if (isUnreadHere(m, locals[m.sender_id])) peers.add(m.sender_id);
    }
    const storedMsg = await AsyncStorage.getItem(`wanas.msg-unread.${uid}`).catch(() => null);
    const msgCount = storedMsg != null && storedMsg !== "" ? Math.max(0, Number(storedMsg) || 0) : peers.size;
    emit({ messages: msgCount, councils: rooms.count ?? 0, video: (vids.count ?? 0) + (stories.count ?? 0) });
  } catch { /* بنسيب الأرقام زي ما هي */ }
}

export function useTabBadges(): TabBadges {
  const [b, setB] = useState<TabBadges>(current);
  useEffect(() => {
    listeners.add(setB);
    void refreshTabBadges();
    const poll = setInterval(() => { if (AppState.currentState === "active") void refreshTabBadges(); }, 30000);
    const app = AppState.addEventListener("change", (s) => { if (s === "active") void refreshTabBadges(); });
    const sub = supabase.auth.onAuthStateChange(() => { void refreshTabBadges(); });
    let t: ReturnType<typeof setTimeout> | null = null;
    const kick = () => { if (t) clearTimeout(t); t = setTimeout(() => void refreshTabBadges(), 400); };
    const ch = supabase.channel(`tab-badges-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "direct_messages" }, kick)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "majlis_rooms" }, kick)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "posts" }, kick)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "stories" }, kick)
      .subscribe();
    const offRt = onRt((e) => { if (e.t === "dm" || e.t === "resync") kick(); });
    return () => { offRt(); listeners.delete(setB); clearInterval(poll); app.remove(); sub.data.subscription.unsubscribe(); if (t) clearTimeout(t); void supabase.removeChannel(ch); };
  }, []);
  return b;
}

/** قراءة رقم تبويب واحد من غير فتح قنوات جديدة (التبويبات بتقرا من نفس المصدر). */
export function useBadgeValue(tab: keyof TabBadges): number {
  const [n, setN] = useState<number>(current[tab]);
  useEffect(() => {
    const f = (b: TabBadges) => setN(b[tab]);
    listeners.add(f);
    f(current);
    return () => { listeners.delete(f); };
  }, [tab]);
  return n;
}
