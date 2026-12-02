import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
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

/** نسخة عامة من الاختيارات عشان الأجهزة التانية تحترمها (تعليقات، مشاركة، حفظ، ريمكس، تنزيل...). */
export async function syncPublicPrefs(all: Record<string, PrefValues>, changed?: { kind: string; key: string }) {
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user.id;
    if (!uid) return;
    await supabase.from("user_public_prefs").upsert({ user_id: uid, prefs: all, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    // «مين يبعتلي» و«تصفية الطلبات» بيتحوّلوا لإعداد الرسايل في السيرفر
    if (changed?.key === "allowRemix") {
      try {
        const cur = await supabase.rpc("remix_settings_get");
        const auto = !!(cur.data as { auto_approve?: boolean } | null)?.auto_approve;
        const allow = (all[changed.kind] ?? {}).allowRemix !== false;
        await supabase.rpc("remix_settings_set", { p_allow: allow, p_auto: auto });
      } catch { /* بنحاول تاني */ }
    }
    const m = all.messages ?? {};
    const wcm = m.whoCanMessage as string | undefined;
    const filt = m.filterRequests as boolean | string | undefined;
    const who = wcm === "none" ? "nobody" : wcm === "friends" ? "friends" : filt === false || filt === "false" ? "everyone" : "friends";
    if (changed?.kind === "messages" && (changed.key === "whoCanMessage" || changed.key === "filterRequests")) await supabase.rpc("set_message_settings", { p_who: who });
  } catch { /* بنحاول تاني مع التغيير الجاي */ }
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
      void syncPublicPrefs(all, { kind, key });
    })();
  };
  return { vals, set };
}
