import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, authStorage, AUTH_STORAGE_KEY, wasUserInitiatedSignOut } from "@/lib/supabase";
import { readStoredSession } from "@/lib/auth-storage";

/** أقصى وقت نستنى فيه استرجاع الجلسة قبل ما نكمّل بالجلسة المحفوظة محليًا (مش بنعتبره خروج). */
const SESSION_TIMEOUT_MS = 5000;

/**
 * الحساب المسجّل مايتطلّعش إلا بخروج المستخدم أو سحب الجلسة من السيرفر.
 * لو التجديد فشل/النت واقع/القراءة اتأخرت: نكمّل بالجلسة المخزّنة. سحب السيرفر الحقيقي بيمسح التخزين
 * (supabase بتعمل كده بس لما السيرفر يرفض refresh token) فبنطلع وقتها.
 */
export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let settled = false;

    const finish = (next: Session | null) => {
      if (!active) return;
      settled = true;
      setSession(next);
      setLoading(false);
    };

    const fallbackToStored = async () => {
      const stored = (await readStoredSession(authStorage, AUTH_STORAGE_KEY)) as Session | null;
      if (active && !settled) finish(stored);
    };

    const timer = setTimeout(() => { void fallbackToStored(); }, SESSION_TIMEOUT_MS);

    supabase.auth
      .getSession()
      .then(async ({ data, error }) => {
        if (__DEV__ && error) console.warn("[WANAS] تعذّر استرجاع الجلسة:", error.message);
        if (data.session) return finish(data.session);
        // مفيش جلسة من supabase: لو لسه في تخزين يبقى الفشل مؤقت (نت/تجديد) فنكمّل بيها.
        const stored = (await readStoredSession(authStorage, AUTH_STORAGE_KEY)) as Session | null;
        finish(stored);
      })
      .catch(async () => { await fallbackToStored(); })
      .finally(() => clearTimeout(timer));

    const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
      if (!active) return;
      if (!next && (event === "SIGNED_OUT" || event === "INITIAL_SESSION") && !wasUserInitiatedSignOut()) {
        // خروج مش مقصود: نتأكد إن التخزين فعلاً اتمسح (سحب سيرفر) قبل ما نطلّع.
        void readStoredSession(authStorage, AUTH_STORAGE_KEY).then((stored) => {
          if (!active) return;
          if (stored) { setSession(stored as Session); setLoading(false); }
          else { setSession(null); setLoading(false); }
        });
        return;
      }
      setSession(next);
      setLoading(false);
    });

    return () => {
      active = false;
      clearTimeout(timer);
      listener.subscription.unsubscribe();
    };
  }, []);

  return { session, loading, userId: session?.user.id ?? null };
}
