import { peerPref } from "@/lib/peer-prefs";
import { supabase } from "@/lib/supabase";
import { signedMediaUrl, saveToDevice } from "@/lib/media";

/**
 * التزنيل (القسم 17) — حفظ محتوى المنشور خارج التطبيق.
 * القفل: نفحص خصوصية المنشور وجدول الحظر قبل أي تنزيل، وما نسمحش
 * بتزنيل المحتوى الخاص أو المخفي عن المستخدم.
 */
export type DownloadReason =
  | "blocked"      // المحظور: مفيش تزنيل
  | "private"      // خصوصية الملف/المنشور: أنا بس وأصحابي
  | "one_time"     // لمرة واحدة: مفيش تزنيل
  | "ok"
  | "error";

export async function checkDownloadAllowed(
  postId: string,
  mediaKind?: string,
  hint?: { authorId?: string }
): Promise<DownloadReason> {
  try {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return "blocked";

    const { data, error } = await supabase
      .from("posts")
      .select("id, author_id, audience, music, media_type")
      .eq("id", postId)
      .maybeSingle();
    const post = data as { author_id: string; audience: string | null; music: unknown; media_type: string | null } | null;
    if (error || !post) {
      // صف المنشور ممكن يكون محجوب بسياسة الظهور عن الحساب ده. المستخدم شايف الكليب بالفعل،
      // فبنكمّل بصاحب الفيديو اللي جاي من الشاشة بدل ما نرجّع خطأ.
      if (hint?.authorId) return finishDownloadCheck(auth.user.id, hint.authorId, null, mediaKind);
      return "error";
    }
    return finishDownloadCheck(auth.user.id, post.author_id, post, mediaKind);
  } catch {
    return "error";
  }
}

/** باقي فحص التزنيل بعد ما نعرف صاحب المنشور (الصف ممكن يكون مش مقروء للحساب ده). */
async function finishDownloadCheck(
  uid: string,
  authorId: string,
  post: { audience: string | null; music: unknown; media_type: string | null } | null,
  mediaKind?: string
): Promise<DownloadReason> {
  if (authorId === uid) return "ok";
  const mus = post?.music as { dl?: string; dlt?: Record<string, string> } | null;
  const kind = mediaKind ?? (post?.media_type as string | null) ?? "";
  const scope = mus?.dlt?.[kind] ?? mus?.dl;
  if (!scope && kind === "video" && (await peerPref<boolean>(authorId, "clips", "allowDownload", true)) === false) return "private";
  if (scope === "me") return "private";
  if (scope === "friends") {
    const { data: fr } = await supabase
      .from("friends")
      .select("user_a")
      .or(`and(user_a.eq.${uid},user_b.eq.${authorId}),and(user_a.eq.${authorId},user_b.eq.${uid})`)
      .limit(1);
    if (!fr?.length) return "private";
  }

  // Mutual-block check: blocked accounts cannot save each other's media
  const { data: block } = await supabase
    .from("blocks")
    .select("id")
    .or(`and(blocker_id.eq.${uid},blocked_id.eq.${authorId}),and(blocker_id.eq.${authorId},blocked_id.eq.${uid})`)
    .limit(1);
  if (block && block.length) return "blocked";

  if (post?.audience === "private" || post?.audience === "only_me") return "private";

  return "ok";
}

const BLOCK_MESSAGES: Record<Exclude<DownloadReason, "ok">, string> = {
  blocked: "المحتوى ده مش متاح للتزنيل",
  private: "المشغّل مفعّل قفل التزنيل على المحتوى ده",
  one_time: "الصورة لمرة واحدة — مش هتقدّر تزنّلها",
  error: "حصلت مشكلة، جرّب تاني",
};

export async function downloadPostMedia(
  postId: string,
  storagePath: string,
  filename: string,
  opts?: { gallery?: boolean; authorId?: string }
): Promise<{ ok: boolean; message?: string; uri?: string }> {
  const reason = await checkDownloadAllowed(postId, undefined, opts?.authorId ? { authorId: opts.authorId } : undefined);
  if (reason !== "ok") return { ok: false, message: BLOCK_MESSAGES[reason] };

  try {
    const signed = await signedMediaUrl(storagePath, 900);
    if (!signed) return { ok: false, message: BLOCK_MESSAGES.error };
    const uri = await saveToDevice(signed, filename, { gallery: opts?.gallery });
    return { ok: true, uri };
  } catch {
    return { ok: false, message: BLOCK_MESSAGES.error };
  }
}