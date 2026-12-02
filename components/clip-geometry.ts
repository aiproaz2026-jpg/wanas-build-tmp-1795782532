/** حسابات هندسة مشغّل اللقطات (دوال صافية عشان تتختبر) */

/** أقصى ارتفاع للميديا = 78% من الشاشة، وعمره ما يعدّي نسبة 9:16 */
export const REEL_MAX_HEIGHT_RATIO = 0.78;

export function reelBox(screenW: number, screenH: number, portrait: boolean): { width: number; height: number } {
  const width = portrait ? screenW : Math.min(screenW, (screenH * 16) / 9);
  const height = portrait ? Math.min(screenH * REEL_MAX_HEIGHT_RATIO, (width * 16) / 9) : (width * 9) / 16;
  return { width, height };
}

/** قرار السحب: مسافة أكتر من 18% من الارتفاع (حد أدنى 55) أو سرعة كفاية */
export function swipeDecision(dy: number, vy: number, h: number): "next" | "prev" | "stay" {
  const dist = Math.max(55, h * 0.18);
  if (dy < -dist || vy < -0.55) return "next";
  if (dy > dist || vy > 0.55) return "prev";
  return "stay";
}

/** مدة إكمال الحركة: على قد المسافة المتبقية وسرعة الصباع، بين 140 و 320 مللي */
export function releaseDuration(h: number, dy: number, vy: number): number {
  const remaining = Math.max(0, h - Math.abs(dy));
  const speed = Math.max(Math.abs(vy), 0.9); // px/ms
  const ms = remaining / speed;
  return Math.round(Math.min(320, Math.max(140, ms)));
}
