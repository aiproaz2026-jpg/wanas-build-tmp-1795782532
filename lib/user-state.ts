import { supabase } from "@/lib/supabase";

/** حالة متزامنة بين الأجهزة في جدول user_state. كل الدوال بتبلع الأخطاء (الجدول ممكن لسه ما اتعملش). */
export async function pushUserState(key: string, value: unknown): Promise<void> {
  try {
    const { data } = await supabase.auth.getUser();
    const uid = data.user?.id;
    if (!uid) return;
    await supabase.from("user_state").upsert({ user_id: uid, key, value: value as never, updated_at: new Date().toISOString() });
  } catch { /* اختياري */ }
}
export async function pullUserState<T>(key: string): Promise<T | null> {
  try {
    const { data } = await supabase.auth.getUser();
    const uid = data.user?.id;
    if (!uid) return null;
    const { data: row } = await supabase.from("user_state").select("value").eq("user_id", uid).eq("key", key).maybeSingle();
    return (row?.value as T) ?? null;
  } catch { return null; }
}
