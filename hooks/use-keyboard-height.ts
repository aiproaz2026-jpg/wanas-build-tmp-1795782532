import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

/**
 * ارتفاع الكيبورد الحالي بالبكسل (صفر لما يكون مقفول).
 * بنسمع أحداث الكيبورد مباشرة بدل ما نعتمد على KeyboardAvoidingView،
 * لأن التطبيق شغال edge-to-edge على أندرويد والـ resize مش بيوصل للشاشة،
 * فبنرفع الكومبوزر بنفسنا بقيمة ارتفاع الكيبورد الحقيقية.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const onShow = Keyboard.addListener(showEvent, (e) => setHeight(Math.round(e.endCoordinates?.height ?? 0)));
    const onHide = Keyboard.addListener(hideEvent, () => setHeight(0));
    return () => {
      onShow.remove();
      onHide.remove();
    };
  }, []);
  return height;
}
