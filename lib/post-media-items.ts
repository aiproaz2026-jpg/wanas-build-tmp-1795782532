/**
 * عناصر ميديا المنشور (كاروسيل).
 *
 * المنشور القديم عنده عنصر واحد في `posts.media_url` + `posts.media_type`.
 * المنشور الجديد بيحط كل العناصر في `posts.media` (jsonb array)، وبرضه بيسيب
 * أول عنصر في `media_url`/`media_type` عشان أي نسخة قديمة من التطبيق تفضل شغالة.
 */

export type PostMediaItem = {
  /** مسار التخزين (أو رابط كامل) زي ما هو مخزّن في posts.media_url. */
  url: string;
  type: "image" | "video";
  /** أبعاد العنصر لو معروفة (بتستخدم لنسبة العرض في الكاروسيل). */
  w?: number;
  h?: number;
  /** مدة الفيديو بالثواني. */
  dur?: number;
};

/** أقصى عدد عناصر في منشور واحد. */
export const MAX_POST_MEDIA = 20;

function normType(t: unknown): "image" | "video" | null {
  const v = String(t ?? "").toLowerCase();
  if (v === "video" || v.startsWith("video/")) return "video";
  if (v === "image" || v === "photo" || v.startsWith("image/")) return "image";
  return null;
}

/**
 * بيقرأ `posts.media` (مصفوفة أو نص JSON) ويرجّع عناصر سليمة بس.
 * أي عنصر من غير رابط بيتم تجاهله، وأي نوع مش صورة/فيديو بيتم تجاهله كمان
 * (الملفات والصوت ليهم مسارهم القديم لوحدهم).
 */
export function parsePostMedia(raw: unknown): PostMediaItem[] {
  if (!raw) return [];
  let arr: unknown = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  const list: unknown[] = Array.isArray(arr) ? arr : arr && typeof arr === "object" ? [arr] : [];
  const out: PostMediaItem[] = [];
  for (const it of list) {
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const url = typeof o.url === "string" ? o.url.trim() : "";
    const type = normType(o.type);
    if (!url || !type) continue;
    const item: PostMediaItem = { url, type };
    if (typeof o.w === "number" && o.w > 0) item.w = Math.round(o.w);
    if (typeof o.h === "number" && o.h > 0) item.h = Math.round(o.h);
    if (typeof o.dur === "number" && o.dur > 0) item.dur = Math.round(o.dur);
    out.push(item);
    if (out.length >= MAX_POST_MEDIA) break;
  }
  return out;
}

type PostLike = {
  media_url?: string | null;
  media_type?: string | null;
  media?: unknown;
};

/**
 * كل عناصر ميديا المنشور بترتيبها.
 * الأولوية لـ`posts.media`، ولو فاضي بنرجع للعنصر الواحد القديم.
 */
export function postMediaItems(post: PostLike | null | undefined): PostMediaItem[] {
  if (!post) return [];
  const multi = parsePostMedia(post.media);
  if (multi.length) return multi;
  const type = normType(post.media_type);
  const url = (post.media_url ?? "").trim();
  if (url && type) return [{ url, type }];
  return [];
}

/** هل المنشور كاروسيل (أكتر من عنصر)؟ */
export function isCarousel(post: PostLike | null | undefined): boolean {
  return postMediaItems(post).length > 1;
}
