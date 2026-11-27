import { useEffect, useState } from "react";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/** تفضيلات التشغيل والبيانات (محلية على الجهاز): تشغيل تلقائي، واي فاي فقط، توفير البيانات، جودة العرض. */
export type MediaPrefs = {
  autoplay: boolean;
  wifiOnly: boolean;
  dataSaver: boolean;
  quality: "original" | "light";
};
export const DEFAULT_PREFS: MediaPrefs = { autoplay: true, wifiOnly: true, dataSaver: false, quality: "original" };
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
      current = { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<MediaPrefs>) };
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

/** هل الجهاز على واي فاي؟ بنستخدم expo-network لو موجود في البناء؛ لو مش موجود نعتبره واي فاي (مجهول). */
let netMod: { getNetworkStateAsync?: () => Promise<{ type?: string }> } | null | undefined;
export async function isOnWifi(): Promise<boolean> {
  if (Platform.OS === "web") return true;
  try {
    if (netMod === undefined) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        netMod = require("expo-network");
      } catch {
        netMod = null;
      }
    }
    if (!netMod?.getNetworkStateAsync) return true;
    const s = await netMod.getNetworkStateAsync();
    const t = String(s?.type ?? "").toUpperCase();
    return t === "WIFI" || t === "ETHERNET" || t === "UNKNOWN" || t === "";
  } catch {
    return true;
  }
}

/** هل التشغيل التلقائي مسموح دلوقتي؟ */
export async function autoplayAllowed(p: MediaPrefs = current): Promise<boolean> {
  if (!p.autoplay || p.dataSaver) return false;
  if (p.wifiOnly) return isOnWifi();
  return true;
}
