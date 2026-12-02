import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase";

/**
 * بيمسح من التخزين الملفات اللي اتشالت أو اتبدلت من منشور — بعد ما الحفظ ينجح بس.
 * مش بيمسح ملف لسه مستخدم في أي منشور تاني. أي فشل بيتجاهل (الملف يفضل بس، مفيش ضرر).
 */
export async function removeStoredMedia(userId: string, paths: string[]): Promise<void> {
  const uniq = Array.from(new Set(paths.filter(Boolean)));
  if (!uniq.length) return;
  const mine = uniq.filter((p) => p.startsWith(`${userId}/`) || p.startsWith(`b2/${userId}/`));
  const free: string[] = [];
  for (const p of mine) {
    const key = p;
    try {
      const a = await supabase.from("posts").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("media_url", key);
      const b = await supabase.from("posts").select("id", { count: "exact", head: true }).is("deleted_at", null).contains("media", [{ url: key }] as never);
      if (!(a.count ?? 0) && !(b.count ?? 0)) free.push(p);
    } catch { /* سيبه */ }
  }
  const small = free.filter((p) => !p.startsWith("b2/"));
  const big = free.filter((p) => p.startsWith("b2/"));
  try { if (small.length) await supabase.storage.from("chat-media").remove(small); } catch { /* best effort */ }
  try {
    if (big.length) {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token) {
        await fetch(`${SUPABASE_URL}/functions/v1/media-sign`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, "content-type": "application/json" },
          body: JSON.stringify({ action: "delete", refs: big }),
        });
      }
    }
  } catch { /* best effort */ }
}
