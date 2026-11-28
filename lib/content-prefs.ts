import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { pullUserState, pushUserState } from "@/lib/user-state";

export type ContentKind = "messages" | "posts" | "majlis" | "clips";
export type PrefValues = Record<string, boolean | string>;

const KEY = "wanas.content-prefs.v1";
let cache: Record<string, PrefValues> | null = null;

async function load(): Promise<Record<string, PrefValues>> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    cache = raw ? (JSON.parse(raw) as Record<string, PrefValues>) : {};
  } catch { cache = {}; }
  const remote = await pullUserState<Record<string, PrefValues>>("content_prefs");
  if (remote) {
    // دمج لكل مفتاح جوه كل نوع: النسخة المحلية بتكسب في المفاتيح اللي اتغيّرت هنا بس،
    // ومفاتيح الأجهزة التانية ما بتضيعش.
    const mergedPrefs: Record<string, PrefValues> = { ...remote };
    for (const [kind, vals] of Object.entries(cache)) mergedPrefs[kind] = { ...(remote[kind] ?? {}), ...vals };
    cache = mergedPrefs;
  }
  return cache;
}

export async function getContentPref(kind: ContentKind, key: string, fallback: boolean | string) {
  return (await load())[kind]?.[key] ?? fallback;
}

/** قراءة فورية من الكاش (بتبدأ التحميل لو لسه)، للفرز في أماكن مش async. */
export function peekContentPref(kind: ContentKind, key: string, fallback: boolean | string) {
  if (!cache) { void load(); return fallback; }
  return cache[kind]?.[key] ?? fallback;
}

export function useContentPrefs(kind: ContentKind) {
  const [vals, setVals] = useState<PrefValues>({});
  useEffect(() => { void load().then((all) => setVals(all[kind] ?? {})); }, [kind]);
  const set = (key: string, value: boolean | string) => {
    setVals((cur) => ({ ...cur, [key]: value }));
    void (async () => {
      const all = await load();
      all[kind] = { ...(all[kind] ?? {}), [key]: value };
      cache = all;
      await AsyncStorage.setItem(KEY, JSON.stringify(all)).catch(() => undefined);
      void pushUserState("content_prefs", all);
    })();
  };
  return { vals, set };
}
