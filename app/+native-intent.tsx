/**
 * روابط المشاركة (https://…/?p=/post/<id>) لما تفتح التطبيق بتودّي على المكان نفسه
 * (منشور / بروفايل / مجلس / شلة) بدل الصفحة الرئيسية.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const u = new URL(path, "https://wanas.invalid");
    const p = u.searchParams.get("p");
    if (p && p.startsWith("/") && !p.startsWith("//")) return p;
    if (/^https?:$/.test(u.protocol) && /(^|\.)wanas\.surge\.sh$/.test(u.hostname) && u.pathname.length > 1) return u.pathname;
  } catch {
    /* مش رابط عادي */
  }
  return path;
}
