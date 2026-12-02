import { Dimensions } from "react-native";

/**
 * مقاس عرض الميديا في الفيد (صورة أو فيديو) — قرار المستخدم (٢ ديسمبر ٢٠٢٦):
 * - أقصى ارتفاع = مقاس الريل (نفس مشغّل الريل: ٧٨٪ من ارتفاع الشاشة، وبحد أقصى ١٦:٩ من العرض).
 * - ميديا أقصر من السقف: بتظهر بمقاسها الطبيعي بالظبط، من غير تمديد ولا فراغات.
 * - ميديا أطول من السقف: بتتقص على السقف (قص من النص)، والضغط بيفتحها كاملة من غير قص.
 */
export const REEL_MAX_HEIGHT_RATIO = 0.78;

/** أقصى ارتفاع مسموح للميديا في الفيد (نفس مقاس الريل). */
export function reelMaxHeight(): number {
  const { width, height } = Dimensions.get("window");
  return Math.min(height * REEL_MAX_HEIGHT_RATIO, (width * 16) / 9);
}

/**
 * ارتفاع الصندوق لعرض معيّن.
 * naturalAspect = العرض ÷ الارتفاع الأصلي. لو مش معروف بنستخدم سقف الريل.
 * cropped=true معناها إن العنصر أطول من السقف فهيتقص (cover) ولازم يفتح كامل عند الضغط.
 */
export function mediaBox(naturalAspect: number | null | undefined, width: number): { height: number; cropped: boolean } {
  const maxH = reelMaxHeight();
  if (!naturalAspect || !isFinite(naturalAspect) || naturalAspect <= 0) return { height: Math.round(maxH), cropped: true };
  const naturalH = width / naturalAspect;
  if (naturalH > maxH) return { height: Math.round(maxH), cropped: true };
  return { height: Math.max(1, Math.round(naturalH)), cropped: false };
}
