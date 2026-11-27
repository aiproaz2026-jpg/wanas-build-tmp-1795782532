/**
 * روابط ونس:
 * - رابط ويب حقيقي (مجاني) على GitHub Pages (repo aiproaz2026-jpg.github.io، جذر الدومين): صفحة بتقرأ المنشور من
 *   Edge Function `share` (json=1) وبتعرضه بصورته/فيديوه، وفيه زر «افتح في ونس» بينده wanas://post/<id>.
 * - رابط التطبيق المباشر wanas:// (الـscheme الثابت مش المشتق من الـbundle).
 */
export const WEB_BASE = "https://aiproaz2026-jpg.github.io";

export function wanasWebLink(path: string): string {
  return `${WEB_BASE}/?p=${encodeURIComponent(path)}`;
}

export function wanasAppLink(path: string): string {
  return `wanas://${path.replace(/^\//, "")}`;
}

/** نص المشاركة: المقتطف + الرابط الحقيقي، ورابط التطبيق لمن عنده ونس. */
export function wanasShareText(path: string, snippet?: string | null): string {
  const s = snippet ? `${snippet.slice(0, 120)}\n` : "";
  return `${s}${wanasWebLink(path)}\nلو معاك تطبيق ونس: ${wanasAppLink(path)}`;
}
