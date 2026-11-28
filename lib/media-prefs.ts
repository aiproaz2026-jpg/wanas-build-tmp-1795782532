import { useEffect, useState } from "react";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import * as Network from "expo-network";

/** تفضيلات التشغيل والبيانات (محلية على الجهاز): تشغيل تلقائي، واي فاي فقط، توفير البيانات، جودة العرض. */
export type MediaPrefs = {
  autoplay: boolean;
  wifiOnly: boolean;
  dataSaver: boolean;
  /** جودة عرض الفيديو: تلقائي حسب الشبكة، أو نسخة محددة (الأصلية/720/480) */
  quality: "auto" | "original" | "720" | "480";
  feedOrder: "recent" | "suggested";
  autoNext: boolean;
};
export const DEFAULT_PREFS: MediaPrefs = { autoplay: true, wifiOnly: true, dataSaver: false, quality: "auto", feedOrder: "recent", autoNext: false };
const KEY = "wanas-media-prefs-v1";

let current: MediaPrefs = DEFAULT_PREFS;
let loaded = false;
const listeners = new Set<(p: MediaPrefs) => void>();

async function readRaw(): Promise<string | null> {
  try {
    if (Platform.OS === "web") return typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    return await SecureStore.getItemAsync(KEY);
  } catch {
    return null;
  }
}

export async function loadMediaPrefs(): Promise<MediaPrefs> {
  if (loaded) return current;
  const raw = await readRaw();
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<MediaPrefs> & { quality?: string };
      // ترحيل القيمة القديمة "light" (كانت تعني توفير البيانات) إلى 480p
      if ((parsed.quality as string | undefined) === "light") parsed.quality = "480";
      current = { ...DEFAULT_PREFS, ...parsed };
    } catch {
      current = DEFAULT_PREFS;
    }
  }
  loaded = true;
  listeners.forEach((l) => l(current));
  return current;
}

export function getMediaPrefs(): MediaPrefs {
  return current;
}

export async function setMediaPrefs(patch: Partial<MediaPrefs>): Promise<MediaPrefs> {
  current = { ...current, ...patch };
  loaded = true;
  listeners.forEach((l) => l(current));
  const raw = JSON.stringify(current);
  try {
    if (Platform.OS === "web") localStorage.setItem(KEY, raw);
    else await SecureStore.setItemAsync(KEY, raw);
  } catch {
    /* الحفظ فشل: التفضيل يفضل شغّال في الجلسة */
  }
  return current;
}

export function useMediaPrefs(): MediaPrefs {
  const [p, setP] = useState(current);
  useEffect(() => {
    listeners.add(setP);
    void loadMediaPrefs().then(setP);
    return () => {
      listeners.delete(setP);
    };
  }, []);
  return p;
}

/** هل الجهاز على واي فاي؟ (expo-network). الحالة المجهولة مش بتتعامل كواي فاي (حفاظًا على باقة المستخدم). */
export async function isOnWifi(): Promise<boolean> {
  if (Platform.OS === "web") return true;
  try {
    const st = await Network.getNetworkStateAsync();
    return st.type === Network.NetworkStateType.WIFI || st.type === Network.NetworkStateType.ETHERNET;
  } catch {
    return false;
  }
}

/** بيبلّغ عند تغيّر الشبكة (واي فاي <-> داتا). */
export function onNetworkChange(cb: () => void): () => void {
  if (Platform.OS === "web") return () => undefined;
  try {
    const sub = Network.addNetworkStateListener(() => cb());
    return () => sub.remove();
  } catch {
    return () => undefined;
  }
}

/** هل التشغيل التلقائي مسموح دلوقتي؟ */
export async function autoplayAllowed(p: MediaPrefs = current): Promise<boolean> {
  if (!p.autoplay || p.dataSaver) return false;
  if (p.wifiOnly) return isOnWifi();
  return true;
}
