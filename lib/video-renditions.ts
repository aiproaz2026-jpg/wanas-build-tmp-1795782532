import { Paths } from "expo-file-system";
import * as Network from "expo-network";
import { useEffect, useState } from "react";
import { publicMediaUrl } from "@/lib/media";
import { getMediaPrefs, useMediaPrefs, type MediaPrefs } from "@/lib/media-prefs";

/**
 * جودات الفيديو الحقيقية:
 * - عند الرفع بنعمل نسخ إضافية على الجهاز (720p و480p) بالـffmpeg الموجود في التطبيق،
 *   والأصل بيتفضل زي ما هو (بدون أي ضغط) واسمه «الأصلي».
 * - المشغّل بيختار المصدر حسب اختيار المستخدم أو الشبكة (expo-network).
 * - فيديوهات قديمة مفيهاش نسخ: بتشتغل بالأصلي بس.
 */
export type Renditions = { "720"?: string; "480"?: string };
export type QualityChoice = "auto" | "original" | "720" | "480";

let ff: typeof import("@wokcito/ffmpeg-kit-react-native") | null = null;
try {
  ff = require("@wokcito/ffmpeg-kit-react-native");
} catch {
  ff = null;
}
const plain = (u: string) => u.replace(/^file:\/\//, "");
export const canMakeRenditions = () => !!ff;

/** بيبني نسخة مضغوطة بارتفاع محدّد (العرض بيتحسب تلقائيًا، بدون تكبير). */
async function one(uri: string, height: number): Promise<string | null> {
  if (!ff) return null;
  const out = `${Paths.cache.uri}wanas-${height}p-${Date.now()}.mp4`;
  try {
    const args = [
      "-y", "-i", plain(uri),
      "-vf", `scale=-2:min(ih\\,${height})`,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
      plain(out),
    ];
    const session = await ff.FFmpegKit.executeWithArguments(args);
    const rc = await session.getReturnCode();
    return ff.ReturnCode.isSuccess(rc) ? out : null;
  } catch {
    return null;
  }
}

/** نسخ 720 و480 محليًا (بيترجع اللي نجح بس). */
export async function makeRenditions(uri: string): Promise<{ "720"?: string; "480"?: string }> {
  const [a, b] = await Promise.all([one(uri, 720), one(uri, 480)]);
  const out: { "720"?: string; "480"?: string } = {};
  if (a) out["720"] = a;
  if (b) out["480"] = b;
  return out;
}

let cellularCache: { at: number; cellular: boolean } = { at: 0, cellular: false };
async function isCellular(): Promise<boolean> {
  if (Date.now() - cellularCache.at < 30000) return cellularCache.cellular;
  try {
    const st = await Network.getNetworkStateAsync();
    const cellular = st.type === Network.NetworkStateType.CELLULAR;
    cellularCache = { at: Date.now(), cellular };
    return cellular;
  } catch {
    return false;
  }
}

/** يختار رابط التشغيل المناسب: اختيار صريح، أو تلقائي حسب الشبكة. */
export function pickRendition(originalPath: string | null | undefined, renditions: Renditions | null | undefined, choice: QualityChoice, cellular: boolean): string | null {
  const orig = publicMediaUrl(originalPath ?? null);
  const r720 = renditions?.["720"] ? publicMediaUrl(renditions["720"]) : null;
  const r480 = renditions?.["480"] ? publicMediaUrl(renditions["480"]) : null;
  if (choice === "480") return r480 ?? r720 ?? orig;
  if (choice === "720") return r720 ?? r480 ?? orig;
  if (choice === "original") return orig ?? r720;
  // تلقائي: على بيانات الموبايل نبدأ بالأخف، وعلى الواي فاي بجودة أعلى
  return cellular ? r480 ?? r720 ?? orig : r720 ?? orig ?? r480;
}

/** وصف قصير للجودة اللي بتشتغل فعلًا (بيتعرض في القائمة). */
export function renditionLabel(url: string | null, originalPath: string | null | undefined, renditions: Renditions | null | undefined): string {
  if (!url) return "—";
  const orig = publicMediaUrl(originalPath ?? null);
  if (renditions?.["720"] && url === publicMediaUrl(renditions["720"])) return "720p";
  if (renditions?.["480"] && url === publicMediaUrl(renditions["480"])) return "480p";
  if (orig && url === orig) return "الأصلي";
  return "—";
}

/** هوك: رابط التشغيل الحالي لفيديو معيّن + هل عنده نسخ أصلًا. */
export function usePlaybackUrl(originalPath: string | null | undefined, renditions: Renditions | null | undefined): { url: string | null; hasRenditions: boolean; choice: QualityChoice; label: string } {
  const prefs = useMediaPrefs();
  const [cellular, setCellular] = useState(false);
  useEffect(() => {
    let alive = true;
    void isCellular().then((c) => { if (alive) setCellular(c); });
    return () => { alive = false; };
  }, [prefs.quality]);
  const choice = (prefs.quality ?? "auto") as QualityChoice;
  const url = pickRendition(originalPath, renditions, choice, cellular);
  const hasRenditions = !!(renditions?.["720"] || renditions?.["480"]);
  return { url, hasRenditions, choice, label: renditionLabel(url, originalPath, renditions) };
}

export const QUALITY_OPTIONS: { key: QualityChoice; label: string; hint: string }[] = [
  { key: "auto", label: "تلقائي", hint: "حسب الشبكة: واي فاي = أعلى جودة، بيانات = الأخف" },
  { key: "original", label: "الأصلي", hint: "أعلى جودة، بيستهلك نت أكتر" },
  { key: "720", label: "720p", hint: "توازن بين الجودة والنت" },
  { key: "480", label: "480p", hint: "الأخف — مناسب للبيانات الضعيفة" },
];
