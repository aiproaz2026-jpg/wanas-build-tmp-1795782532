import { supabase } from "@/lib/supabase";

/** اختيارات الناس التانية (من جدول user_public_prefs) عشان نحترمها: مشاركة، حفظ، ريمكس، تنزيل، تحويل، إظهار الأعداد. */
export type PeerPrefs = Record<string, Record<string, boolean | string>>;
const cache = new Map<string, { at: number; prefs: PeerPrefs }>();
const inflight = new Map<string, Promise<PeerPrefs>>();
const TTL = 60_000;

export async function getPeerPrefs(userId: string | null | undefined): Promise<PeerPrefs> {
  if (!userId) return {};
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL) return hit.prefs;
  const pending = inflight.get(userId);
  if (pending) return pending;
  const p = (async () => {
    try {
      const { data } = await supabase.from("user_public_prefs").select("prefs").eq("user_id", userId).maybeSingle();
      const prefs = ((data as { prefs?: PeerPrefs } | null)?.prefs ?? {}) as PeerPrefs;
      cache.set(userId, { at: Date.now(), prefs });
      return prefs;
    } catch { return {}; } finally { inflight.delete(userId); }
  })();
  inflight.set(userId, p);
  return p;
}

/** قيمة اختيار واحد لشخص، بالافتراضي لو مالوش اختيار. */
export async function peerPref<T extends boolean | string>(userId: string | null | undefined, kind: string, key: string, def: T): Promise<T> {
  const v = (await getPeerPrefs(userId))[kind]?.[key];
  return (v === undefined ? def : (v as T));
}

/** نفس اللي فوق بس من الكاش (للرسم السريع). بيبدأ التحميل لو لسه. */
export function peekPeerPref<T extends boolean | string>(userId: string | null | undefined, kind: string, key: string, def: T): T {
  if (!userId) return def;
  const hit = cache.get(userId);
  if (!hit) { void getPeerPrefs(userId); return def; }
  const v = hit.prefs[kind]?.[key];
  return v === undefined ? def : (v as T);
}

import { useEffect, useState } from "react";
/** هوك: اختيار شخص (يتحمّل مرة) */
export function usePeerPref<T extends boolean | string>(userId: string | null | undefined, kind: string, key: string, def: T): T {
  const [v, setV] = useState<T>(() => peekPeerPref(userId, kind, key, def));
  useEffect(() => {
    let live = true;
    if (!userId) return;
    void peerPref(userId, kind, key, def).then((x) => { if (live) setV(x); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, kind, key]);
  return v;
}

export function clearPeerPrefsCache() { cache.clear(); }
