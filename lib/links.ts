/**
 * روابط ونس:
 * - رابط ويب حقيقي (مجاني) على Supabase Edge Function `share`: بيعرض معاينة المنشور
 *   بصورته واسم صاحبه، وفيه زر «افتح في ونس» بينده wanas://post/<id>.
 * - رابط التطبيق المباشر wanas:// (الـscheme الثابت مش المشتق من الـbundle).
 */
export const WEB_BASE = "https://jsahypfghttityckdkpu.supabase.co/functions/v1/share";

export function wanasWebLink(path: string): string {
  return `${WEB_BASE}?p=${encodeURIComponent(path)}`;
}

export function wanasAppLink(path: string): string {
  return `wanas://${path.replace(/^\//, "")}`;
}

/** نص المشاركة: المقتطف + الرابط الحقيقي، ورابط التطبيق لمن عنده ونس. */
export function wanasShareText(path: string, snippet?: string | null): string {
  const s = snippet ? `${snippet.slice(0, 120)}\n` : "";
  return `${s}${wanasWebLink(path)}\nلو معاك تطبيق ونس: ${wanasAppLink(path)}`;
}
