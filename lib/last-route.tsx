import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, usePathname } from "expo-router";
import { useEffect } from "react";

/**
 * «يفتح على آخر حاجة كان عليها» — بنحفظ آخر تبويب ظاهر على الجهاز،
 * وأول ما التطبيق يفتح بيرجع لنفس التبويب بدل ما يرميه على الرئيسية.
 *
 * مهم: ممنوع استخدام usePathname/useRouter جوه شجرة _layout الجذر (فوق الـStack) —
 * ده بيعمل حلقة تحديث لا نهائية (Maximum update depth) وبيقفل التطبيق عند الفتح.
 * عشان كده الحفظ بيتم من جوه تبويبات (tabs) والاسترجاع بيستخدم راوتر المكتبة
 * من غير هوك، بعد أول رسمة.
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

/** يتنادى جوه تبويبات (tabs) — بيسجّل التبويب الظاهر كل ما يتغير. */
export function useSaveLastRoute() {
  const pathname = usePathname() ?? "/";
  useEffect(() => {
    void saveLastRoute(pathname);
  }, [pathname]);
}

let restoreStarted = false;

/** استرجاع آخر تبويب مرة واحدة — من غير هوكات، بعد ما الراوتر يبقى جاهز. */
export async function restoreLastRouteOnce(): Promise<void> {
  if (restoreStarted) return;
  restoreStarted = true;
  const last = await getLastRoute();
  if (!last) return;
  try {
    router.replace(last as never);
  } catch {
    /* لو الراوت مش جاهز، نفضل على الحالي */
  }
}
