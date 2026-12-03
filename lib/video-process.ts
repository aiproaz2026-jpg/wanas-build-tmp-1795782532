import { Paths } from "expo-file-system";

/** معالجة فيديو native (FFmpeg): تغيير الجودة + علامة مائية PNG. بيرجع null لو الموديول مش متاح (ويب/بناء قديم). */
let ff: typeof import("@wokcito/ffmpeg-kit-react-native") | null = null;
try { ff = require("@wokcito/ffmpeg-kit-react-native"); } catch { ff = null; }

const plain = (u: string) => u.replace(/^file:\/\//, "");

export type Quality = "original" | "2160" | "1440" | "1080" | "720" | "480";

export async function processVideo(input: string, opts: { quality: Quality; badgePng?: string | null; endCardPng?: string | null }): Promise<string | null> {
  if (!ff || (opts.quality === "original" && !opts.badgePng && !opts.endCardPng)) return null;
  const out = `${Paths.cache.uri}wanas-${Date.now()}.mp4`;
  // min(ih,N): ما نكبّرش الفيديو أكبر من أصله (التكبير بيزوّد الحجم من غير جودة)
  const scale = opts.quality === "original" ? "" : `scale=-2:min(ih\\,${opts.quality})`;
  // جودة شبه غير مفقودة: crf 18، نفس الدقة والصوت
  const enc = ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart"];
  let w = 0, h = 0, hasAudio = false;
  {
    try {
      const info = await ff.FFprobeKit.getMediaInformation(plain(input));
      const mi = info.getMediaInformation();
      const streams = (mi?.getStreams?.() ?? []) as { getType: () => string; getWidth: () => number; getHeight: () => number }[];
      for (const st of streams) {
        if (st.getType() === "video" && !w) {
          w = Number(st.getWidth()); h = Number(st.getHeight());
          // فيديو الموبايل الطولي غالبًا مخزّن أفقي مع rotation: ffmpeg بيلفّه فالمقاس الفعلي بيتبدّل
          try {
            const props = (st as unknown as { getAllProperties?: () => Record<string, unknown> }).getAllProperties?.() ?? {};
            const tags = (props.tags ?? {}) as Record<string, string>;
            const side = (props.side_data_list ?? []) as { rotation?: number }[];
            const rot = Math.abs(Number(tags.rotate ?? side[0]?.rotation ?? 0)) % 180;
            if (rot === 90) [w, h] = [h, w];
          } catch { /* من غير rotation */ }
        }
        if (st.getType() === "audio") hasAudio = true;
      }
    } catch { /* نكمّل من غير بطاقة النهاية */ }
  }
  const inputs: string[] = ["-y", "-i", plain(input)];
  let idx = 1;
  const badgeIdx = opts.badgePng ? idx++ : -1;
  if (opts.badgePng) inputs.push("-i", plain(opts.badgePng));
  const useEnd = !!opts.endCardPng && w > 0 && h > 0;
  const endIdx = useEnd ? idx++ : -1;
  if (useEnd) inputs.push("-loop", "1", "-t", "4", "-i", plain(opts.endCardPng as string));
  const silIdx = useEnd && hasAudio ? idx++ : -1;
  if (silIdx >= 0) inputs.push("-f", "lavfi", "-t", "4", "-i", "anullsrc=r=44100:cl=stereo");

  const parts: string[] = [];
  let cur = "[0:v]";
  if (scale) { parts.push(`${cur}${scale}[sv]`); cur = "[sv]"; }
  if (badgeIdx >= 0) {
    // العلامة بنسبة 12.5% من عرض الفيديو (اختيار عبدالله: مقاس A) والمسافة من الركن بنسبة كمان
    const bw = w > 0 ? Math.max(40, Math.round(w * 0.125)) : 0;
    const mx = w > 0 ? Math.round(w * 0.033) : 16;
    const my = h > 0 ? Math.round(h * 0.028) : 16;
    if (bw) parts.push(`[${badgeIdx}:v]scale=${bw}:-1[bs]`);
    const badgeSrc = bw ? "[bs]" : `[${badgeIdx}:v]`;
    parts.push(`${cur}${badgeSrc}overlay=x=W-w-${mx}:y=${my}[ov]`);
    cur = "[ov]";
  }
  if (useEnd) {
    const q = opts.quality === "original" ? 0 : Number(opts.quality);
    const oh = q && h > q ? q : h;
    const ow = Math.round((w * oh) / h / 2) * 2;
    parts.push(`${cur}setsar=1,fps=30,format=yuv420p[mv]`);
    parts.push(`[${endIdx}:v]scale=${ow}:${oh}:force_original_aspect_ratio=decrease,pad=${ow}:${oh}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,scale=w='trunc(iw*(1+0.06*t/4)/2)*2':h='trunc(ih*(1+0.06*t/4)/2)*2':eval=frame,crop=${ow}:${oh},fps=30,format=yuv420p,fade=t=in:st=0:d=0.6,fade=t=out:st=3.5:d=0.5[ev]`);
    if (silIdx >= 0) {
      parts.push(`[0:a]aresample=44100,aformat=channel_layouts=stereo[a0]`);
      parts.push(`[mv][a0][ev][${silIdx}:a]concat=n=2:v=1:a=1[vo][ao]`);
    } else parts.push(`[mv][ev]concat=n=2:v=1:a=0[vo]`);
  }

  /**
   * ترميز الفيديو على أجهزة مختلفة: libx264 مش مضمون في كل بناء ffmpeg-kit،
   * فبنجرّب أكتر من مُرمِّز بالترتيب لحد ما واحد ينجح (مهم لفيديوهات HEVC).
   */
  const encoders: string[][] = [
    enc,
    ["-c:v", "h264_mediacodec", "-b:v", "6M", "-pix_fmt", "yuv420p", "-movflags", "+faststart"],
    ["-c:v", "mpeg4", "-q:v", "4", "-pix_fmt", "yuv420p", "-movflags", "+faststart"],
  ];
  for (const encArgs of encoders) {
    const args: string[] = [...inputs];
    if (useEnd) {
      args.push("-filter_complex", parts.join(";"), "-map", "[vo]");
      if (silIdx >= 0) args.push("-map", "[ao]", "-c:a", "aac", "-b:a", "256k");
    } else {
      if (parts.length) args.push("-filter_complex", parts.join(";"), "-map", cur, "-map", "0:a?");
      args.push("-c:a", "aac");
    }
    args.push(...encArgs, plain(out));
    try {
      const session = await ff.FFmpegKit.executeWithArguments(args);
      const rc = await session.getReturnCode();
      if (ff.ReturnCode.isSuccess(rc)) return out;
    } catch { /* جرّب المُرمِّز اللي بعده */ }
  }
  return null;
}
