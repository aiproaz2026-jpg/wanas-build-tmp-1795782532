import { Platform } from "react-native";
import { requireNativeModule } from "expo-modules-core";

type NativeKeyboardInsets = {
  getInset: () => number;
  setNativePad?: (enabled: boolean) => void;
  addListener: (event: string, cb: (payload: { height: number }) => void) => { remove: () => void };
};

let native: NativeKeyboardInsets | null = null;
try {
  if (Platform.OS === "android") native = requireNativeModule<NativeKeyboardInsets>("KeyboardInsets");
} catch {
  native = null;
}

/** ارتفاع الكيبورد الحالي بالـdp من الـIME insets الحقيقية (أندرويد فقط). */
export function getKeyboardInset(): number {
  try {
    return Math.max(0, Math.round(native?.getInset() ?? 0));
  } catch {
    return 0;
  }
}

/** متابعة تغيّر ارتفاع الكيبورد. بيرجّع دالة إلغاء. */
export function subscribeKeyboardInset(cb: (height: number) => void): () => void {
  if (!native) return () => undefined;
  try {
    const sub = native.addListener("onInsets", (p) => cb(Math.max(0, Math.round(p?.height ?? 0))));
    return () => sub.remove();
  } catch {
    return () => undefined;
  }
}

/** يفعّل تقصير جذر React Native نفسه بمقدار الكيبورد (بدل رفع JS). */
export function setNativeKeyboardPad(enabled: boolean) {
  try {
    native?.setNativePad?.(enabled);
  } catch {
    /* الموديول مش موجود — عادي */
  }
}

export function hasNativeKeyboardPad(): boolean {
  return !!native?.setNativePad;
}
