import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

/**
 * ارتفاع الكيبورد الحالي بالبكسل (صفر لما يكون مقفول).
 * بنسمع أحداث الكيبورد مباشرة بدل ما نعتمد على KeyboardAvoidingView،
 * لأن التطبيق شغال edge-to-edge على أندرويد والـ resize مش بيوصل للشاشة،
 * فبنرفع الكومبوزر بنفسنا بقيمة ارتفاع الكيبورد الحقيقية.
 *
 * ولو حدث الإظهار اتأخر أو ماجاش خالص (بيحصل على بعض أجهزة أندرويد مع edge-to-edge)،
 * فيه قراءة احتياطية من Keyboard.metrics كل نص ثانية، فالخانة بتطلع فوق الكيبورد على أي حال.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const onShow = Keyboard.addListener(showEvent, (e) => setHeight(Math.round(e.endCoordinates?.height ?? 0)));
    const onHide = Keyboard.addListener(hideEvent, () => setHeight(0));
    // احتياطي: بعض الأجهزة مابتبعتش keyboardDidShow مع edge-to-edge
    let change: { remove: () => void } | null = null;
    try {
      change = Keyboard.addListener("keyboardWillChangeFrame" as "keyboardWillShow", (e) => {
        setHeight(Math.round(e.endCoordinates?.height ?? 0));
      });
    } catch {
      change = null;
    }
    const poll = setInterval(() => {
      const metrics = (Keyboard as unknown as { metrics?: () => { height?: number } | undefined }).metrics;
      if (typeof metrics !== "function") return;
      // Keyboard.metrics() بيرمي TypeError لو الـ observer لسه مش جاهز (بيحصل أول ثانية بعد الفتح)،
      // فبنلفّه في try/catch عشان مايتسجّلش كخطأ قاتل عند الإقلاع.
      let h = 0;
      try {
        h = Math.round(metrics()?.height ?? 0);
      } catch {
        return;
      }
      setHeight((prev) => (prev === h ? prev : h));
    }, 500);
    return () => {
      onShow.remove();
      onHide.remove();
      change?.remove();
      clearInterval(poll);
    };
  }, []);
  return height;
}
