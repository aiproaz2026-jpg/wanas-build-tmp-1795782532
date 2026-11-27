/** ترتيب قائمة اللغات: العربي أولًا، وبعده لغات العالم بعدد المتحدثين (إجمالي تقريبي، تنازليًا). */
const ORDER = ["ar", "en", "zh", "hi", "es", "fr", "bn", "pt", "ru", "ur", "id", "de", "ja", "sw", "mr", "te", "tr", "ta", "vi", "ko", "it", "th", "fa", "gu", "pl", "uk", "kn", "ml", "ms", "ha", "my", "pa", "yo", "ro", "nl", "fil", "am", "ne", "az", "uz", "kk", "si", "so", "zu", "hu", "el", "cs", "sv", "bg", "sr", "hr", "sk", "he", "da", "fi", "no", "ka", "hy", "km", "ckb", "ps", "sd", "af"];
export function sortBySpeakers<T extends { code: string }>(list: T[]): T[] {
  const rank = (c: string) => { const i = ORDER.indexOf(c); return i < 0 ? 999 : i; };
  return [...list].sort((a, b) => rank(a.code) - rank(b.code));
}
/** الاسم بلغة الواجهة (Intl.DisplayNames لو متاح) وإلا الاسم العربي. */
export function nameIn(code: string, uiLang: string, fallback: string): string {
  try {
    const D = (Intl as any).DisplayNames;
    if (D) { const n = new D([uiLang], { type: "language" }).of(code); if (n && n !== code) return n; }
  } catch { /* اختياري */ }
  return fallback;
}
