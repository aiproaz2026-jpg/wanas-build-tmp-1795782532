/**
 * قراءة مدة الفيديو من الملف نفسه (MP4) لما المشغّل مايعرفش يقولها.
 *
 * ليه؟ على أندرويد expo-video بيرجّع `player.duration = 0` مع بعض الفيديوهات
 * (خصوصًا اللي الـ moov بتاعها في آخر الملف)، فالواجهة بتفضل تقرا 00:00
 * والعدّاد بيمشي عادي. هنا بنقرا الـ mvhd من بايتات الملف ونحسب المدة بالثواني.
 */

function be32(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}
function be64(b: Uint8Array, o: number): number {
  return be32(b, o) * 4294967296 + be32(b, o + 4);
}

/** مدة MP4 من الـ mvhd (نسخة 0 أو 1). بترجع 0 لو مالقتهاش. */
export function mp4DurationFromBytes(b: Uint8Array): number {
  for (let i = 0; i + 32 < b.length; i++) {
    if (b[i] === 0x6d && b[i + 1] === 0x76 && b[i + 2] === 0x68 && b[i + 3] === 0x64) {
      const version = b[i + 4];
      if (version === 0) {
        const timescale = be32(b, i + 16);
        const duration = be32(b, i + 20);
        if (timescale > 0 && duration > 0) return duration / timescale;
      } else if (version === 1) {
        const timescale = be32(b, i + 24);
        const duration = be64(b, i + 28);
        if (timescale > 0 && duration > 0) return duration / timescale;
      }
    }
  }
  return 0;
}

const cache = new Map<string, number>();

async function slice(url: string, range: string): Promise<Uint8Array | null> {
  try {
    const r = await fetch(url, { headers: { Range: range } });
    if (!r.ok && r.status !== 206) return null;
    const ab = await r.arrayBuffer();
    return new Uint8Array(ab);
  } catch {
    return null;
  }
}

/** مدة الفيديو بالثواني — بتقرا أول ٦٤ كيلو، ولو الـ moov في الآخر بتقرا آخر ٦٤ كيلو. */
export async function probeVideoDuration(url: string | null | undefined): Promise<number> {
  if (!url || !/^https?:/i.test(url)) return 0;
  const hit = cache.get(url);
  if (hit != null) return hit;
  const head = await slice(url, "bytes=0-65535");
  let d = head ? mp4DurationFromBytes(head) : 0;
  if (!d) {
    const tail = await slice(url, "bytes=-131072");
    if (tail) d = mp4DurationFromBytes(tail);
  }
  d = Math.max(0, Math.round(d * 100) / 100);
  if (d > 0) cache.set(url, d);
  return d;
}
