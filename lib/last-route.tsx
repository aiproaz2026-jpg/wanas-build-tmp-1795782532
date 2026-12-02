import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter, usePathname } from "expo-router";
import { useEffect, useRef } from "react";

/**
 * «يفتح على آخر حاجة كان عليها» — بنحفظ آخر تبويب ظاهر على الجهاز،
 * وأول ما التطبيق يفتح (وكان مقفول/النت مقطوع) بيرجع لنفس التبويب
 * بدل ما يرميه على الرئيسية. الحفظ بيتم بس للتبويبات الآمنة عشان
 * أي شاشة داخلية محتاجة بيانات تفتح طبيعي.
 */
const KEY = "wanas:last-route:v1";

/** التبويبات اللي يسمح نرجع لها على البارد */
const RESTORABLE = ["/", "/video", "/councils", "/messages", "/profile"];

export function isRestorableRoute(path: string): boolean {
  const clean = (path || "/").split("?")[0];
  return RESTORABLE.includes(clean);
}

export async function saveLastRoute(path: string) {
  try {
    if (!isRestorableRoute(path)) return;
    await AsyncStorage.setItem(KEY, (path || "/").split("?")[0]);
  } catch {
    /* التخزين مش متاح — نتجاهل */
  }
}

export async function getLastRoute(): Promise<string | null> {
  try {
    const v = await AsyncStorage.getItem(KEY);
    if (v && isRestorableRoute(v)) return v;
    return null;
  } catch {
    return null;
  }
}

/**
 * مكوّن صامت جوه شجرة الراوتر: بيرجّع آخر تبويب مرة واحدة عند الفتح،
 * وبيسجّل التبويب الحالي كل ما يتغير.
 */
export function LastRouteRestore({ enabled = true }: { enabled?: boolean }) {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const restored = useRef(false);

  useEffect(() => {
    if (!enabled || restored.current) return;
    restored.current = true;
    void (async () => {
      const last = await getLastRoute();
      if (!last) return;
      const now = (pathname || "/").split("?")[0];
      if (last === now) return;
      try {
        router.replace(last as never);
      } catch {
        /* لو الراوت مش جاهز، نفضل على الحالي */
      }
    })();
    // مرة واحدة بس عند أول تركيب
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    void saveLastRoute(pathname);
  }, [pathname]);

  return null;
}
