/**
 * منطق الترتيب البحت (بدون شبكة): بيُستخدم كاحتياطي لو الـRPC مش موجود،
 * وبيتختبر بمفرده. نفس فكرة rank_posts في السيرفر لكن بإشارات أقل (اللي على الجهاز بس).
 */
export type RankablePost = {
  id: string;
  author_id: string;
  body?: string | null;
  created_at: string;
  likes_count?: number | null;
  comments_count?: number | null;
  views_count?: number | null;
};

export type RankContext = { me: string | null; follows: ReadonlySet<string>; now?: number; halfLifeHours?: number };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** درجة بوست واحد: شعبية + نسبة تفاعل + متابَع، مضروبة في حداثة، وعقوبة سبام. */
export function scorePost(p: RankablePost, ctx: RankContext, burstCount = 1, dupIndex = 1): number {
  const now = ctx.now ?? Date.now();
  const l = Math.max(0, p.likes_count ?? 0);
  const c = Math.max(0, p.comments_count ?? 0);
  const v = Math.max(0, p.views_count ?? 0);
  const ageH = Math.max(0, (now - new Date(p.created_at).getTime()) / 3600000);
  const fresh = Math.max(0.05, Math.pow(0.5, ageH / (ctx.halfLifeHours ?? 24)));
  const pop = Math.min(1.5, Math.log(1 + l + 2 * c + 0.05 * v) / Math.log(51));
  const rate = Math.min(1, (l + 2 * c) / (v + 10));
  const rel = (ctx.follows.has(p.author_id) ? 1 : 0) + (ctx.me && p.author_id === ctx.me ? 0.3 : 0);
  let spam = Math.pow(0.6, Math.max(0, burstCount - 3));
  if (dupIndex > 1) spam *= 0.3;
  if (l > 3 * v + 20) spam *= 0.35;
  return Math.max(0, 0.45 * pop + 0.35 * rate + rel) * (0.2 + 0.8 * fresh) * spam;
}

/** تنويع: كل بوست إضافي لنفس الكاتب بيتضرب في decay^(ترتيبه-1). */
export function diversify<T extends { author_id: string }>(items: { item: T; score: number }[], decay = 0.6): { item: T; score: number }[] {
  const seen = new Map<string, number>();
  return [...items]
    .sort((a, b) => b.score - a.score)
    .map((x) => {
      const n = seen.get(x.item.author_id) ?? 0;
      seen.set(x.item.author_id, n + 1);
      return { item: x.item, score: x.score * Math.pow(decay, n) };
    })
    .sort((a, b) => b.score - a.score);
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** ترتيب محلي كامل (احتياطي). */
export function rankLocal<T extends RankablePost>(posts: T[], ctx: RankContext, limit = 30): T[] {
  const hourKey = (p: T) => `${p.author_id}|${new Date(p.created_at).toISOString().slice(0, 13)}`;
  const burst = new Map<string, number>();
  for (const p of posts) burst.set(hourKey(p), (burst.get(hourKey(p)) ?? 0) + 1);
  const dupSeen = new Map<string, number>();
  const ordered = [...posts].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  const dupIdx = new Map<string, number>();
  for (const p of ordered) {
    const b = norm(p.body);
    if (b.length < 8) { dupIdx.set(p.id, 1); continue; }
    const k = `${p.author_id}|${b}`;
    const n = (dupSeen.get(k) ?? 0) + 1;
    dupSeen.set(k, n);
    dupIdx.set(p.id, n);
  }
  const scored = posts.map((p) => ({ item: p, score: scorePost(p, ctx, burst.get(hourKey(p)) ?? 1, dupIdx.get(p.id) ?? 1) }));
  return diversify(scored).slice(0, limit).map((x) => x.item);
}

/** رتّب الصفوف حسب قايمة ids (اللي مش في القايمة تتشال). */
export function orderByIds<T extends { id: string }>(rows: T[], ids: string[]): T[] {
  const m = new Map(rows.map((r) => [r.id, r] as const));
  const out: T[] = [];
  for (const id of ids) { const r = m.get(id); if (r) out.push(r); }
  return out;
}

/** بذرة بتتغير كل 10 دقايق: الترتيب ثابت وانت بتمرّر، ويتنوّع شوية مع الوقت. */
export function rankSeed(now = Date.now()): number {
  return Math.floor(now / 600000) % 100000;
}

export { clamp as _clamp };
