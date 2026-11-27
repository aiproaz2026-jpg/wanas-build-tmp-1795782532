/** روابط ونس: رابط ويب https + رابط التطبيق wanas:// (الـscheme الثابت مش المشتق من الـbundle). */
export const WEB_BASE = "https://aiproaz2026-jpg.github.io/wanas-links";
export function wanasWebLink(path: string): string {
  return `${WEB_BASE}/?p=${encodeURIComponent(path)}`;
}
export function wanasAppLink(path: string): string {
  return `wanas://${path.replace(/^\//, "")}`;
}
export function wanasShareText(path: string, snippet?: string | null): string {
  const s = snippet ? `${snippet.slice(0, 120)}\n` : "";
  return `${s}${wanasWebLink(path)}\nلو معاك تطبيق ونس: ${wanasAppLink(path)}`;
}
