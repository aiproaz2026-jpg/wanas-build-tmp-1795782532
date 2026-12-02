/**
 * تخزين الجلسة المقاوم للأعطال: نسخة أساسية (SecureStore) + نسخة احتياطية (AsyncStorage).
 * القراءة اللي بترجع null بالغلط (عطل مؤقت في الـKeystore) كانت بتخلّي supabase تفتكر إن مفيش جلسة
 * وبتطلّعك. هنا بنعيد المحاولة وبنقرأ من النسخة الاحتياطية. الحذف بيمسح الاتنين (خروج حقيقي/سحب من السيرفر).
 */
export type KV = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
};

const MIRROR_PREFIX = "wanas.auth.mirror.";

export function createResilientStorage(primary: KV, mirror: KV, retries = 2) {
  return {
    async getItem(key: string): Promise<string | null> {
      let value: string | null = null;
      for (let i = 0; i <= retries; i++) {
        try {
          value = (await primary.getItem(key)) ?? null;
          if (value) return value;
          break; // قراءة سليمة رجّعت فاضي: مش خطأ، نجرّب الاحتياطي بس
        } catch {
          // عطل مؤقت: نعيد المحاولة
        }
      }
      try {
        const m = (await mirror.getItem(MIRROR_PREFIX + key)) ?? null;
        if (m) {
          // رجّعها للأساسي لو قدرنا
          try { await primary.setItem(key, m); } catch { /* مش مهم */ }
          return m;
        }
      } catch { /* مفيش احتياطي */ }
      return null;
    },
    async setItem(key: string, value: string): Promise<void> {
      let primaryErr: unknown = null;
      try { await primary.setItem(key, value); } catch (e) { primaryErr = e; }
      // primary failed: drop its stale copy so reads fall through to the newer mirror
      // (a stale rotated refresh token would be "already used" and force a logout).
      if (primaryErr) { try { await primary.removeItem(key); } catch { /* ignore */ } }
      try { await mirror.setItem(MIRROR_PREFIX + key, value); } catch (e) { if (primaryErr) throw e; }
    },
    async removeItem(key: string): Promise<void> {
      try { await primary.removeItem(key); } catch { /* نكمّل */ }
      try { await mirror.removeItem(MIRROR_PREFIX + key); } catch { /* نكمّل */ }
    },
  };
}

/** يقرأ الجلسة المحفوظة محليًا من غير أي شبكة أو تجديد. بيرجع null لو مفيش أو التالفة. */
export async function readStoredSession(storage: Pick<KV, "getItem">, storageKey: string) {
  try {
    const raw = await storage.getItem(storageKey);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (s && typeof s.refresh_token === "string" && s.user && typeof s.access_token === "string") return s;
    return null;
  } catch {
    return null;
  }
}
