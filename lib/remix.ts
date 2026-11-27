import { Paths } from "expo-file-system";
import { publicMediaUrl, saveToDevice } from "@/lib/media";
import { supabase } from "@/lib/supabase";

/**
 * ريميكس ونس — طلب موافقة من صاحب الفيديو قبل أي حاجة، وبعد الموافقة:
 * - لو الاتنين فيديو: تركيب حقيقي على الجهاز (ffmpeg، مجاني ومتوفر في التطبيق)
 *   فوق/تحت: الأصلي في النص العلوي، وتصويرك في النص السفلي، بنفس الدقة (1080×1920) والصوت مدمج.
 * - لو مش ممكن (ويب/موديول مش متاح/فشل): نسخة «تضمين» — المنشور بيربط بالأصلي
 *   ويعرضه جنب كليبك مع كريدت لصاحبه.
 */

export type RemixStatus = "self" | "none" | "pending" | "approved" | "declined" | "disabled" | "blocked" | "missing" | "anon";

export type RemixState = { status: RemixStatus; override?: string | null; allow?: boolean; auto_approve?: boolean };

export async function remixStatus(postId: string): Promise<RemixState> {
  const { data, error } = await supabase.rpc("remix_status", { p_post: postId });
  if (error) return { status: "none" };
  return (data as RemixState) ?? { status: "none" };
}

export async function requestRemix(postId: string): Promise<{ status: RemixStatus; request?: string; auto?: boolean }> {
  const { data, error } = await supabase.rpc("request_remix", { p_post: postId });
  if (error) throw error;
  return (data as { status: RemixStatus; request?: string; auto?: boolean }) ?? { status: "none" };
}

export async function respondRemix(requestId: string, approve: boolean): Promise<{ ok: boolean; status?: string; error?: string }> {
  const { data, error } = await supabase.rpc("respond_remix", { p_request: requestId, p_approve: approve });
  if (error) throw error;
  return (data as { ok: boolean; status?: string; error?: string }) ?? { ok: false };
}

export async function getRemixSettings(): Promise<{ allow: boolean; auto_approve: boolean }> {
  const { data } = await supabase.rpc("remix_settings_get");
  const d = (data ?? {}) as { allow?: boolean; auto_approve?: boolean };
  return { allow: d.allow !== false, auto_approve: !!d.auto_approve };
}

export async function setRemixSettings(allow: boolean, autoApprove: boolean): Promise<void> {
  const { error } = await supabase.rpc("remix_settings_set", { p_allow: allow, p_auto: autoApprove });
  if (error) throw error;
}

/** استثناء لكل فيديو: allow / deny / null (يرجع لإعداد الحساب). */
export async function setVideoRemixOverride(postId: string, mode: "allow" | "deny" | null): Promise<void> {
  const { error } = await supabase.rpc("patch_post_music", { p_post: postId, p_patch: { rmx: mode } });
  if (error) throw error;
}

let ff: typeof import("@wokcito/ffmpeg-kit-react-native") | null = null;
try {
  ff = require("@wokcito/ffmpeg-kit-react-native");
} catch {
  ff = null;
}
const plain = (u: string) => u.replace(/^file:\/\//, "");
export const canComposeOnDevice = () => !!ff;

type Probe = { duration: number; hasAudio: boolean; width: number; height: number };
async function probe(uri: string): Promise<Probe> {
  const out: Probe = { duration: 0, hasAudio: false, width: 0, height: 0 };
  if (!ff) return out;
  try {
    const info = await ff.FFprobeKit.getMediaInformation(plain(uri));
    const mi = info.getMediaInformation();
    out.duration = Number(mi?.getDuration?.() ?? 0) || 0;
    const streams = (mi?.getStreams?.() ?? []) as { getType: () => string; getWidth: () => number; getHeight: () => number }[];
    for (const st of streams) {
      if (st.getType() === "video" && !out.width) {
        out.width = Number(st.getWidth()) || 0;
        out.height = Number(st.getHeight()) || 0;
      }
      if (st.getType() === "audio") out.hasAudio = true;
    }
  } catch {
    /* نكمّل بالافتراضات */
  }
  return out;
}

/**
 * تركيب الريميكس: فوق/تحت 1080×1920، crf 18 (شبه بدون فقدان)، الصوت مشترك.
 * بيرجّع مسار الملف الناتج، أو null لو التركيب مش متاح/فشل.
 */
export async function composeRemix(originalPath: string, mineUri: string): Promise<string | null> {
  if (!ff) return null;
  try {
    const url = publicMediaUrl(originalPath);
    if (!url) return null;
    const local = await saveToDevice(url, `remix-src-${Date.now()}.mp4`, { track: false });
    const [a, b] = await Promise.all([probe(local), probe(mineUri)]);
    const out = `${Paths.cache.uri}wanas-remix-${Date.now()}.mp4`;
    const parts = [
      "[0:v]scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960,setsar=1,fps=30[v0]",
      "[1:v]scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960,setsar=1,fps=30[v1]",
      "[v0][v1]vstack=inputs=2[v]",
    ];
    // لو أحد الفيديوين مالوش صوت، بنولّد صمت بدله عشان الدمج ينجح
    if (a.hasAudio) parts.push("[0:a]aresample=44100,aformat=channel_layouts=stereo[a0]");
    else parts.push("anullsrc=r=44100:cl=stereo,atrim=0:600[a0]");
    if (b.hasAudio) parts.push("[1:a]aresample=44100,aformat=channel_layouts=stereo[a1]");
    else parts.push("anullsrc=r=44100:cl=stereo,atrim=0:600[a1]");
    parts.push("[a0][a1]amix=inputs=2:duration=longest:dropout_transition=0[am]");
    const limit = a.duration > 0 && b.duration > 0 ? Math.min(a.duration, b.duration) : 0;
    const args = [
      "-y", "-i", plain(local), "-i", plain(mineUri),
      "-filter_complex", parts.join(";"),
      "-map", "[v]", "-map", "[am]",
      "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
      ...(limit > 0 ? ["-t", limit.toFixed(2)] : []),
      plain(out),
    ];
    const session = await ff.FFmpegKit.executeWithArguments(args);
    const rc = await session.getReturnCode();
    return ff.ReturnCode.isSuccess(rc) ? out : null;
  } catch {
    return null;
  }
}

/** نص الكريدت اللي بيتحط في الكابشن لو صاحب الريميكس مش كاتب حاجة. */
export function remixCredit(handle: string | null | undefined): string {
  return handle ? `ريميكس مع @${handle}` : "ريميكس على ونس";
}
