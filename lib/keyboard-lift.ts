import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Platform, type LayoutChangeEvent } from "react-native";

/**
 * رفع المحتوى فوق الكيبورد على أي أندرويد (edge-to-edge أو resize).
 * لو النافذة نفسها اتصغرت بسبب الكيبورد (adjustResize) منرفعش تاني، وإلا هيبقى رفع مزدوج.
 * بيرجع { lift, onLayout }: حط onLayout على الحاوية اللي flex:1 وارفع بـ lift.
 */
export function useKeyboardLift() {
  const [kb, setKb] = useState(0);
  const [h, setH] = useState(0);
  const h0 = useRef(0);
  useEffect(() => {
    if (Platform.OS === "web") return;
    const show = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hide = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const a = Keyboard.addListener(show, (e) => setKb(e.endCoordinates?.height ?? 0));
    const b = Keyboard.addListener(hide, () => setKb(0));
    return () => { a.remove(); b.remove(); };
  }, []);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const height = e.nativeEvent.layout.height;
    setH(height);
    if (kb === 0) h0.current = height;
  }, [kb]);
  const shrink = kb > 0 && h0.current > 0 ? Math.max(0, h0.current - h) : 0;
  const lift = kb > 0 ? Math.max(0, kb - shrink) : 0;
  return { lift, kb, onLayout };
}
