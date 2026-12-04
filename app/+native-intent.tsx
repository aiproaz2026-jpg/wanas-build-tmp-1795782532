/**
 * روابط المشاركة (https://…/?p=/post/<id>) لما تفتح التطبيق بتودّي على المكان نفسه
 * (منشور / بروفايل / مجلس / شلة) بدل الصفحة الرئيسية.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const u = new URL(path, "https://wanas.invalid");
    const rf = /^\/rtforce\/([a-z0-9]+)$/.exec(u.pathname);
    if (rf) {
      // تشخيص فقط: تثبيت مزود التحديث اللحظي (auto لإلغاء التثبيت)
      void import("@/lib/rt").then((m) => m.rtForce(rf[1] === "auto" ? null : rf[1]));
      return "/";
    }
    const p = u.searchParams.get("p");
    if (p && p.startsWith("/") && !p.startsWith("//")) return p;
    if (/^https?:$/.test(u.protocol) && /(^|\.)wanas\.surge\.sh$/.test(u.hostname) && u.pathname.length > 1) return u.pathname;
  } catch {
    /* مش رابط عادي */
  }
  return path;
}
