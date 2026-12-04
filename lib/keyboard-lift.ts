import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Keyboard, Platform, type LayoutChangeEvent } from "react-native";
import { runOnJS, useAnimatedKeyboard, useAnimatedReaction } from "react-native-reanimated";

/**
 * ارتفاع الكيبورد (بالـdp) — مصدر واحد لكل شاشات التطبيق.
 *
 * ليه مكناش بنعتمد على KeyboardAvoidingView أو على أحداث Keyboard لوحدها؟
 * التطبيق شغال edge-to-edge، وعلى أندرويد ١٥+ الويندو مابتصغرش لما الكيبورد يفتح
 * (adjustResize بيتبقى ملغي)، وأحداث Keyboard بترجع صفر. فالقياس الصح هو
 * WindowInsets.Type.ime، وبنقراه من reanimated (useAnimatedKeyboard).
 * وبناخد الأكبر بينه وبين أحداث Keyboard كاحتياطي على أي جهاز.
 */
const listeners = new Set<() => void>();
let kbHeight = 0;

function publish(h: number) {
  const v = Math.max(0, Math.round(h || 0));
  if (v === kbHeight) return;
  kbHeight = v;
  // سطر تشخيص واحد لكل فتح/قفل كيبورد — بيبان في logcat بالـtag ReactNativeJS
  console.log(`[wanas.kb] ime=${v}dp`);
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function getSnapshot() {
  return kbHeight;
}

/**
 * بيتحمّل مرة واحدة في جذر التطبيق. بيجمع القياس من مصدرين وبيوزّعه على كل الشاشات.
 * لازم يكون جوه شجرة reanimated (مش شرط يكون جوه أي Provider تاني).
 */
export function KeyboardHeightListener() {
  // المصدر الأساسي: الـIME insets من نافذة التطبيق نفسها (WindowInsets.Type.ime).
  // على أندرويد ٣٠+ دي القيمة الرسمية، وعلى ٢٤–٢٩ androidx بيشتقّها من systemWindowInsets.
  const anim = useAnimatedKeyboard({ isStatusBarTranslucentAndroid: true, isNavigationBarTranslucentAndroid: true });
  const [nativeH, setNativeH] = useState(0);
  useAnimatedReaction(
    () => Math.round(anim.height.value ?? 0),
    (h, prev) => {
      if (h !== prev) runOnJS(setNativeH)(h);
    },
    [],
  );

  // مصدر احتياطي (مشيلش الأساسي): أحداث Keyboard بتاعة react-native + قراءة Keyboard.metrics.
  // موجود عشان الأجهزة القديمة اللي مابتبعتش insets، ولما الويندو بتتصغّر بنفسها (adjustResize).
  const [rnH, setRnH] = useState(0);
  useEffect(() => {
    if (Platform.OS === "web") return;
    const show = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hide = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const onShow = Keyboard.addListener(show, (e) => setRnH(Math.round(e.endCoordinates?.height ?? 0)));
    const onHide = Keyboard.addListener(hide, () => setRnH(0));
    let change: { remove: () => void } | null = null;
    try {
      change = Keyboard.addListener("keyboardWillChangeFrame" as "keyboardWillShow", (e) => setRnH(Math.round(e.endCoordinates?.height ?? 0)));
    } catch {
      change = null;
    }
    const poll = setInterval(() => {
      const metrics = (Keyboard as unknown as { metrics?: () => { height?: number } | undefined }).metrics;
      if (typeof metrics !== "function") return;
      const h = Math.round(metrics()?.height ?? 0);
      setRnH((prev) => (prev === h ? prev : h));
    }, 400);
    return () => {
      onShow.remove();
      onHide.remove();
      change?.remove();
      clearInterval(poll);
    };
  }, []);

  // القيمة المنشورة = الأكبر بين المصدرين، فمفيش مصدر يقدر يصفّر قياس التاني،
  // ومفيش أي شرط على إصدار أندرويد في الكود.
  useEffect(() => {
    publish(Math.max(nativeH, rnH));
  }, [nativeH, rnH]);

  return null;
}

/** ارتفاع الكيبورد الحالي لأي مكوّن في أي شاشة (بيتحدّث لوحده). */
export function useKeyboardHeight(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * الرفع الجاهز لأي شريط كتابة.
 * بيرجع { lift, kb, onLayout }: حط onLayout على الحاوية اللي flex:1 في الشاشة،
 * وارفع الشريط بـ lift (marginBottom أو paddingBottom).
 * لو الويندو نفسها اتصغّرت (adjustResize شغال) بنخصم مقدار الصغر عشان مايحصلش رفع مزدوج.
 */
export function useKeyboardLift() {
  const kb = useKeyboardHeight();
  const [h, setH] = useState(0);
  const h0 = useRef(0);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const height = Math.round(e.nativeEvent.layout.height);
    setH(height);
    if (kb === 0 && height > 0) h0.current = height;
  }, [kb]);
  const shrink = kb > 0 && h0.current > 0 && h > 0 ? Math.max(0, h0.current - h) : 0;
  const lift = kb > 0 ? Math.max(0, kb - shrink) : 0;
  return { lift, kb, onLayout };
}
