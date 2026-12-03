import { supabase } from "@/lib/supabase";
import { orderByIds, rankSeed } from "@/lib/ranking-core";

export { rankLocal, rankSeed, orderByIds } from "@/lib/ranking-core";

export type RankSurface = "feed" | "clips" | "explore";
export type RankedId = { post_id: string; score: number; reason: string };

/** ids مرتّبة من السيرفر (rank_posts). null = الدالة مش موجودة/فشلت، فالمتصل يرجع للطريقة القديمة. */
export async function fetchRankedIds(
  surface: RankSurface,
  opts: { limit?: number; offset?: number; category?: string | null; seed?: number } = {},
): Promise<RankedId[] | null> {
  try {
    const { data, error } = await supabase.rpc("rank_posts", {
      p_surface: surface,
      p_limit: opts.limit ?? 30,
      p_offset: opts.offset ?? 0,
      p_category: opts.category ?? null,
      p_seed: opts.seed ?? rankSeed(),
    });
    if (error || !Array.isArray(data)) return null;
    return data as RankedId[];
  } catch {
    return null;
  }
}

/**
 * بوستات مرتّبة جاهزة للعرض: بتنده rank_posts وبعدين بتجيب نفس الأعمدة اللي الشاشة بتستخدمها (RLS شغّال)
 * وترجّعها بنفس ترتيب السيرفر. null = استخدم الاستعلام القديم.
 */
export async function fetchRankedPosts<T extends { id: string }>(
  select: string,
  surface: RankSurface,
  opts: { limit?: number; offset?: number; category?: string | null; seed?: number } = {},
): Promise<T[] | null> {
  const ranked = await fetchRankedIds(surface, opts);
  // نتيجة فاضية من السيرفر (مثلاً مفيش بوستات جوه نافذة الطازة) = نرجع للاستعلام القديم بدل موجز فاضي
  if (!ranked || !ranked.length) return null;
  const ids = ranked.map((r) => r.post_id);
  const { data, error } = await supabase.from("posts").select(select).in("id", ids).is("deleted_at", null);
  if (error || !data) return null;
  return orderByIds(data as unknown as T[], ids);
}

/** اكتشف: بوستات (واجهة بيانات فقط، لسه مفيش UI بيستخدمها). */
export function fetchExplorePosts<T extends { id: string }>(select: string, limit = 24, offset = 0): Promise<T[] | null> {
  return fetchRankedPosts<T>(select, "explore", { limit, offset });
}

export type RankedPerson = { id: string; username: string | null; display_name: string | null; is_verified: boolean | null; verification_tone: string | null };

/**
 * حسابات الفحص (QA/OTP/دعوات) بتتشال جوه استعلام الداتابيز نفسه، مش بعد ما القايمة ترجع.
 * البادئات دي بتغطي كل حسابات الفحص المتعملة لحد دلوقتي وأي حساب جديد بنفس الاسم.
 */
export const TEST_USERNAME_PREFIXES = ["wanasqa", "wanasinv", "wanasotp", "wanasinval"] as const;

type NotFilterable = { not: (column: string, operator: string, value: string) => unknown };

/** بيضيف شرط استثناء حسابات الفحص على أي استعلام profiles (الفلاتر بتتنفّذ على السيرفر). */
export function excludeTestAccounts<T>(query: T): T {
  let out: unknown = query;
  for (const prefix of TEST_USERNAME_PREFIXES) {
    out = (out as NotFilterable).not("username", "ilike", `${prefix}%`);
  }
  return out as T;
}

/** ناس مقترحين (rank_people). null = استخدم الاستعلام القديم. */
export async function fetchSuggestedPeople(limit = 8): Promise<RankedPerson[] | null> {
  try {
    // بنطلب مجموعة أكبر من السيرفر عشان بعد استثناء حسابات الفحص يفضل عندنا ناس حقيقية نعرضها
    const pool = Math.max(limit * 6, 40);
    const { data, error } = await supabase.rpc("rank_people", { p_limit: pool, p_seed: rankSeed() });
    if (error || !Array.isArray(data)) return null;
    const ids = (data as { person_id: string }[]).map((r) => r.person_id);
    if (!ids.length) return [];
    const { data: rows, error: e2 } = await excludeTestAccounts(
      supabase.from("profiles").select("id, username, display_name, is_verified, verification_tone").in("id", ids),
    );
    if (e2 || !rows) return null;
    return orderByIds(rows as RankedPerson[], ids).slice(0, limit);
  } catch {
    return null;
  }
}
