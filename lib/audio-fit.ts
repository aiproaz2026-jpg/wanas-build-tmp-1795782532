import { Paths, File } from "expo-file-system";
import type { PickedMedia } from "@/lib/media";

/** ملفات الصوت الكبيرة (لحد 300 ميجا): بتتضغط على الجهاز لـAAC بحيث تدخل تحت حد التخزين المجاني (50 ميجا). */
let ff: typeof import("@wokcito/ffmpeg-kit-react-native") | null = null;
try { ff = require("@wokcito/ffmpeg-kit-react-native"); } catch { ff = null; }

export const AUDIO_MAX_PICK = 300 * 1024 * 1024;
export const AUDIO_FIT_LIMIT = 48 * 1024 * 1024;
const TARGET_BYTES = 46 * 1024 * 1024;
const MIN_KBPS = 48;
const MAX_KBPS = 192;
const plain = (u: string) => u.replace(/^file:\/\//, "");

export type FitResult = { media: PickedMedia } | { error: string };

/** بيرجّع الملف زي ما هو لو أصغر من ~48 ميجا، وإلا بيضغطه (AAC) بأعلى جودة تتسع. */
export async function fitAudio(m: PickedMedia, onProgress?: (pct: number) => void): Promise<FitResult> {
  const size = m.size ?? 0;
  if (size <= AUDIO_FIT_LIMIT) return { media: m };
  if (size > AUDIO_MAX_PICK) return { error: "ملف الصوت أكبر من 300 ميجا" };
  if (!ff) return { error: "ضغط الصوت مش متاح في النسخة دي. اختار ملف أصغر من 48 ميجا." };
  try {
    const info = await ff.FFprobeKit.getMediaInformation(plain(m.uri));
    const durSec = parseFloat(String((await info.getMediaInformation())?.getDuration?.() ?? "0"));
    if (!durSec || !isFinite(durSec)) return { error: "مقدرتش أقرا مدة الملف. جرّب ملف تاني." };
    const kbps = Math.min(MAX_KBPS, Math.floor((TARGET_BYTES * 8) / durSec / 1000));
    if (kbps < MIN_KBPS) return { error: `الملف طويل جدًا (${Math.round(durSec / 60)} دقيقة) ومينفعش يتضغط ويدخل تحت 48 ميجا بجودة مقبولة. اقصّه أو اختار ملف أقصر.` };
    const out = `${Paths.cache.uri}wanas-audio-${Date.now()}.m4a`;
    ff.FFmpegKitConfig.enableStatisticsCallback((st) => { try { onProgress?.(Math.min(99, Math.round((st.getTime() / 1000 / durSec) * 100))); } catch {} });
    const session = await ff.FFmpegKit.executeWithArguments(
      ["-y", "-i", plain(m.uri), "-vn", "-c:a", "aac", "-b:a", `${kbps}k`, "-ar", "44100", "-movflags", "+faststart", plain(out)],
    );
    // progress is reported through the statistics callback when available
    const rc = await session.getReturnCode();
    if (!ff.ReturnCode.isSuccess(rc)) return { error: "تعذّر ضغط الملف الصوتي. جرّب ملف تاني." };
    onProgress?.(100);
    const f = new File(out);
    const outSize = f.exists ? f.size : 0;
    if (!outSize || outSize > 50 * 1024 * 1024) return { error: "الملف لسه كبير بعد الضغط. اقصّه أو اختار ملف أقصر." };
    const base = m.name.replace(/\.[^.]+$/, "");
    return { media: { uri: out, name: `${base}.m4a`, mime: "audio/mp4", size: outSize, kind: "audio" } };
  } catch {
    return { error: "تعذّر ضغط الملف الصوتي. جرّب ملف تاني." };
  }
}
