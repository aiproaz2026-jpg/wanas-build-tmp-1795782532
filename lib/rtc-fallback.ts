/**
 * احتياطي المكالمات/الغرف: لو voice-token (LiveKit بكل سيرفراته) فشل، نطلب rtc-token مزود تاني.
 * التطبيق بيفتح بس المزودات اللي بتشتغل برابط في WebView (jitsi*, digitalsamba). أي مزود تاني (videosdk, agora, zegocloud, stream...)
 * بنعيد الطلب بـ force_fail باسمه لحد ما ناخد مزود نعرفه، عشان المكالمة ما تفشلش.
 */
import { supabase } from "@/lib/supabase";

const OPENABLE = /^(jitsi|digitalsamba)/;
const ALL = ["livekit", "videosdk", "agora", "zegocloud", "stream", "daily", "cloudflare", "digitalsamba", "jitsi", "jitsi_8x8", "jitsi_ffmuc", "jitsi_fsf"];

export async function fetchRtcFallback(kind: string, id: string): Promise<{ url: string; provider: string } | null> {
  const room = `wanas-${kind}-${id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 80) || "room"}`;
  const fail: string[] = ["livekit"];
  for (let i = 0; i < ALL.length; i++) {
    try {
      const { data, error } = await supabase.functions.invoke("rtc-token", { body: { room, kind: kind === "vcall" ? "call" : kind === "live" ? "live" : kind === "call" ? "call" : "voice", force_fail: fail.join(",") } });
      const d = data as { provider?: string; url?: string } | null;
      if (error || !d?.provider) return null;
      if (d.url && OPENABLE.test(d.provider)) return { url: d.url, provider: d.provider };
      if (fail.includes(d.provider)) return null; // السيرفر مصمم على نفس المزود: نوقف بدل لفّة لا نهاية لها
      fail.push(d.provider);
    } catch { return null; }
  }
  return null;
}
