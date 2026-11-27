import { Paths } from "expo-file-system";

/** معالجة فيديو native (FFmpeg): تغيير الجودة + علامة مائية PNG. بيرجع null لو الموديول مش متاح (ويب/بناء قديم). */
let ff: typeof import("@wokcito/ffmpeg-kit-react-native") | null = null;
try { ff = require("@wokcito/ffmpeg-kit-react-native"); } catch { ff = null; }

const plain = (u: string) => u.replace(/^file:\/\//, "");

export type Quality = "original" | "2160" | "1440" | "1080" | "720" | "480";

export async function processVideo(input: string, opts: { quality: Quality; badgePng?: string | null }): Promise<string | null> {
  if (!ff || (opts.quality === "original" && !opts.badgePng)) return null;
  const out = `${Paths.cache.uri}wanas-${Date.now()}.mp4`;
  // min(ih,N): ما نكبّرش الفيديو أكبر من أصله (التكبير بيزوّد الحجم من غير جودة)
  const scale = opts.quality === "original" ? "" : `scale=-2:min(ih\\,${opts.quality})`;
  const args = ["-y", "-i", plain(input)];
  if (opts.badgePng) args.push("-i", plain(opts.badgePng));
  if (opts.badgePng) {
    const pre = scale ? `[0:v]${scale}[v];[v][1:v]` : "[0:v][1:v]";
    args.push("-filter_complex", `${pre}overlay=W-w-20:H-h-20`);
  } else if (scale) args.push("-vf", scale);
  args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-c:a", "copy", "-movflags", "+faststart", plain(out));
  const session = await ff.FFmpegKit.executeWithArguments(args);
  const rc = await session.getReturnCode();
  return ff.ReturnCode.isSuccess(rc) ? out : null;
}
