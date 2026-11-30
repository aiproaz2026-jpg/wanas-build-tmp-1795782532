import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/lib/supabase";

/**
 * كاش «اعرض اللي معاك وحدّث في الخلفية»: آخر نسخة من القائمة بتتعرض فورًا وبعدين التحميل الحقيقي دايمًا بيشتغل وبيحل محلها.
 * مربوط بحساب المستخدم (مفيش تسريب بين حسابين)، وبينتهي بعد يومين، وأي خطأ فيه بيتتجاهل.
 */
const V = "v1";
const MAX_AGE = 2 * 24 * 3600 * 1000;
const MAX_CHARS = 600_000;

async function keyFor(name: string): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user?.id;
    return uid ? `wanas:swr:${V}:${uid}:${name}` : null;
  } catch { return null; }
}

export async function readCache<T>(name: string): Promise<T | null> {
  try {
    const k = await keyFor(name);
    if (!k) return null;
    const raw = await AsyncStorage.getItem(k);
    if (!raw) return null;
    const j = JSON.parse(raw) as { t: number; d: T };
    if (!j || typeof j.t !== "number" || Date.now() - j.t > MAX_AGE) return null;
    return j.d;
  } catch { return null; }
}

export function writeCache(name: string, data: unknown): void {
  void (async () => {
    try {
      const k = await keyFor(name);
      if (!k) return;
      const s = JSON.stringify({ t: Date.now(), d: data });
      if (s.length > MAX_CHARS) return;
      await AsyncStorage.setItem(k, s);
    } catch { /* اختياري */ }
  })();
}
