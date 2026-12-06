import { supabase } from "@/lib/supabase";
import { prefetchMedia, publicMediaUrl } from "@/lib/media";

/** كاش صغير لصور الملفات الشخصية: كل صفحة بتطلب صورة المستخدم مرة واحدة بس، والطلبات المتزامنة بتتجمع في استعلام واحد. */
const cache = new Map<string, string | null>();
const stamp = new Map<string, number>();
const TTL = 5 * 60 * 1000;
const listeners = new Set<(id: string, url: string | null) => void>();
/** يبلّغ كل الصور المعروضة لما صورة مستخدم تتغيّر (من غير ما نستنى إعادة فتح الشاشة). */
export function subscribeAvatar(cb: (id: string, url: string | null) => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
const waiters = new Map<string, Array<(v: string | null) => void>>();
let timer: ReturnType<typeof setTimeout> | null = null;

export function cachedAvatar(userId: string): string | null | undefined {
  return cache.get(userId);
}

export function setCachedAvatar(userId: string, path: string | null) {
  const url = publicMediaUrl(path);
  // مسار لسه بيتوقّع: مانخزّنش null (كانت هتفضل فاضية لحد انتهاء الـTTL)
  if (path && !url) {
    void prefetchMedia([path]).then(() => {
      const u = publicMediaUrl(path);
      if (!u) return;
      cache.set(userId, u);
      stamp.set(userId, Date.now());
      listeners.forEach((l) => l(userId, u));
    });
    return;
  }
  cache.set(userId, url);
  stamp.set(userId, Date.now());
  listeners.forEach((l) => l(userId, url));
}

/** يمسح الصورة المخزنة (بعد تغيير الصورة) عشان الطلب الجاي يجيب الجديدة. */
export function invalidateAvatar(userId?: string) {
  if (userId) cache.delete(userId); else cache.clear();
}

async function flush() {
  timer = null;
  const ids = Array.from(waiters.keys());
  const batch = new Map(waiters);
  waiters.clear();
  try {
    const { data } = await supabase.from("profiles").select("id, avatar_url").in("id", ids);
    const found = new Map((data ?? []).map((r) => [r.id as string, (r.avatar_url as string | null) ?? null]));
    // وقّع كل الأفاتارات في نداء واحد قبل ما نخزّنها
    await prefetchMedia(ids.map((id) => found.get(id) ?? null));
    for (const id of ids) {
      const url = publicMediaUrl(found.get(id) ?? null);
      cache.set(id, url);
      stamp.set(id, Date.now());
      batch.get(id)?.forEach((cb) => cb(url));
    }
  } catch {
    for (const id of ids) batch.get(id)?.forEach((cb) => cb(null));
  }
}

export function loadAvatar(userId: string): Promise<string | null> {
  const hit = cache.get(userId);
  if (hit !== undefined && Date.now() - (stamp.get(userId) ?? 0) < TTL) return Promise.resolve(hit);
  return new Promise((resolve) => {
    const list = waiters.get(userId) ?? [];
    list.push(resolve);
    waiters.set(userId, list);
    if (!timer) timer = setTimeout(() => void flush(), 30);
  });
}
