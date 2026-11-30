/**
 * روابط ونس:
 * - رابط ويب حقيقي (مجاني) على GitHub Pages (repo aiproaz2026-jpg.github.io، جذر الدومين): صفحة بتقرأ المنشور من
 *   Edge Function `share` (json=1) وبتعرضه بصورته/فيديوه، وفيه زر «افتح في ونس» بينده wanas://post/<id>.
 * - رابط التطبيق المباشر wanas:// (الـscheme الثابت مش المشتق من الـbundle).
 */
export const WEB_BASE = "https://wanas.surge.sh";
/** الدومين القديم (لسه شغال للروابط اللي اتبعتت قبل كده). */
export const LEGACY_WEB_BASE = "https://aiproaz2026-jpg.github.io";

/** رابط مقروء: /u/<username> للبروفايل، و/post/<id> و/council/<id> … للباقي. */
export function wanasWebLink(path: string, username?: string | null): string {
  if (/^\/user\//.test(path) && username) return `${WEB_BASE}/u/${encodeURIComponent(username)}`;
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${WEB_BASE}${clean}`;
}

let myUsernameCache: string | null = null;
/** رابط ركني (بالـusername) — بيقرا اسم الحساب مرة ويخزنه. لو مفيش username بيرجع للـid. */
export async function myProfileLink(): Promise<string> {
  const { supabase } = await import("@/lib/supabase");
  const uid = (await supabase.auth.getUser()).data.user?.id;
  if (!uid) return "";
  if (!myUsernameCache) {
    const { data } = await supabase.from("profiles").select("username").eq("id", uid).maybeSingle();
    myUsernameCache = (data as { username?: string | null } | null)?.username ?? null;
  }
  return wanasWebLink(`/user/${uid}`, myUsernameCache);
}

export function wanasAppLink(path: string): string {
  return `wanas://${path.replace(/^\//, "")}`;
}

/** نص المشاركة: المقتطف + الرابط الحقيقي، ورابط التطبيق لمن عنده ونس. */
export function wanasShareText(path: string, snippet?: string | null): string {
  const s = snippet ? `${snippet.slice(0, 120)}\n` : "";
  return `${s}${wanasWebLink(path)}\nلو معاك تطبيق ونس: ${wanasAppLink(path)}`;
}
