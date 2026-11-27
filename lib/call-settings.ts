import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/lib/supabase";

export type CallSettings = {
  /** جودة صوت عالية (بتستهلك إنترنت أكتر) */
  hqAudio: boolean;
  /** عزل الضوضاء */
  noiseSuppression: boolean;
  /** منع رنين المكالمات من غير الأصدقاء */
  blockNonFriends: boolean;
  /** رنين هادئ: اهتزاز فقط بدون صوت */
  quietRing: boolean;
};

export const DEFAULT_CALL_SETTINGS: CallSettings = { hqAudio: true, noiseSuppression: true, blockNonFriends: false, quietRing: false };
const KEY = "wanas.callSettings.v1";
let cache: CallSettings = DEFAULT_CALL_SETTINGS;

export async function loadCallSettings(): Promise<CallSettings> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) cache = { ...DEFAULT_CALL_SETTINGS, ...JSON.parse(raw) };
  } catch { /* الافتراضي */ }
  return cache;
}
export function getCallSettings() {
  return cache;
}
export async function saveCallSettings(patch: Partial<CallSettings>) {
  cache = { ...cache, ...patch };
  try { await AsyncStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* مش حرج */ }
  return cache;
}

/** هل الشخص ده صديق؟ (جدول friends فيه user_a/user_b) */
export async function isFriend(me: string, other: string): Promise<boolean> {
  try {
    const { data } = await supabase
      .from("friends")
      .select("user_a")
      .or(`and(user_a.eq.${me},user_b.eq.${other}),and(user_a.eq.${other},user_b.eq.${me})`)
      .limit(1);
    return !!data?.length;
  } catch {
    return true; // لو الفحص فشل منحجبش المكالمة
  }
}
