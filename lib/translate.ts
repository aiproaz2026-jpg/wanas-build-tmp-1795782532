import AsyncStorage from "@react-native-async-storage/async-storage";
import { UI_LANGS } from "@/lib/i18n";

/**
 * الترجمة الحقيقية داخل ونس.
 * تستخدم نقطة ترجمة عامة مجانية (MyMemory) عبر fetch، بدون مفاتيح في التطبيق.
 * لو الشبكة وقعت أو الخدمة رجّعت خطأ، ترجع null والتطبيق يقول للمستخدم إن الترجمة مش متاحة.
 */

const LANG_KEY = "wanas.translate.lang";
const AUTO_KEY = "wanas.translate.auto";
/** لهجات عربية (سيرفر Gemini بس) — باقي الرموز لغات عادية. */
export const DIALECT_CODES = ["fusha", "masri", "khaligi", "shami"] as const;
export const DIALECT_NAMES: Record<string, string> = { fusha: "فصحى", masri: "مصري", khaligi: "خليجي", shami: "شامي" };
const isDialect = (c: string) => (DIALECT_CODES as readonly string[]).includes(c);
const GTX: Record<string, string> = { fil: "tl", zh: "zh-CN", he: "iw", fusha: "ar", masri: "ar", khaligi: "ar", shami: "ar" };
const gtxCode = (c: string) => GTX[c] ?? c;

export const LANG_OPTIONS: { code: string; label: string }[] = [
  { code: "ar", label: "العربي" },
  ...Object.entries(DIALECT_NAMES).map(([code, label]) => ({ code, label })),
  ...UI_LANGS.filter((l) => l.code !== "ar").map((l) => ({ code: l.code, label: l.label })),
];

let cachedLang: string | null = null;
export function setTargetLang(code: string) {
  cachedLang = code;
  AsyncStorage.setItem(LANG_KEY, code).catch(() => {});
}
/** لغة الترجمة المفضلة: اللي اختارها المستخدم، وإلا لغة الواجهة، وإلا الإنجليزي. */
export async function getTargetLang(): Promise<string> {
  if (cachedLang) return cachedLang;
  const stored = await AsyncStorage.getItem(LANG_KEY).catch(() => null);
  const ui = await AsyncStorage.getItem("wanas.ui.lang").catch(() => null);
  return (cachedLang = stored || ui || "en");
}
export function targetLangLabel(): string {
  const code = cachedLang || "en";
  return LANG_OPTIONS.find((l) => l.code === code)?.label ?? "الإنجليزي";
}
export async function getAutoSuggest(): Promise<boolean> {
  return (await AsyncStorage.getItem(AUTO_KEY).catch(() => null)) === "1";
}
export function setAutoSuggest(v: boolean) {
  AsyncStorage.setItem(AUTO_KEY, v ? "1" : "0").catch(() => {});
}
/** نسبة الحروف العربية في النص (للاقتراح التلقائي وتجنّب «ترجمة» عربي لعربي). */
export function arabicShare(text: string): number {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (!letters.length) return 0;
  // البسط لازم يعدّ حروف بس: الأرقام العربية-الهندية (٠-٩) جوه نفس النطاق، وكانت بتخلي النسبة تعدّي ١.
  const arabic = letters.filter((ch) => /[\u0600-\u06FF]/.test(ch)).length;
  return arabic / letters.length;
}
export function sameScriptAsTarget(text: string, target: string): boolean {
  const ar = arabicShare(text) > 0.5;
  const arTarget = target === "ar" || isDialect(target);
  return ar === arTarget;
}

const CACHE_KEY = "wanas.translate.cache.v1";
const CACHE_MAX = 200;
let cache: Map<string, string> | null = null; // ترتيب الإدخال = الأحدث استخدامًا في الآخر (LRU)
async function loadCache() {
  if (cache) return cache;
  try { cache = new Map(JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) || "[]")); } catch { cache = new Map(); }
  return cache;
}
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function touch(c: Map<string, string>, key: string, val: string) {
  c.delete(key); c.set(key, val);
  while (c.size > CACHE_MAX) c.delete(c.keys().next().value as string);
  if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; AsyncStorage.setItem(CACHE_KEY, JSON.stringify([...c])).catch(() => {}); }, 1500);
}

/** المسار الأول: ترجمة مجانية بكشف اللغة تلقائيًا (من أي لغة لأي لغة). */
async function viaGtx(text: string, to: string, from?: string): Promise<string | null> {
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${from ? gtxCode(from) : "auto"}&tl=${gtxCode(to)}&dt=t&q=${encodeURIComponent(text.slice(0, 1800))}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = (await res.json()) as [Array<[string]>, unknown, string];
    const out = (json[0] ?? []).map((x) => x[0]).join("").trim();
    const src = json[2];
    if (src === gtxCode(to) && !from) return text;
    return out || null;
  } catch {
    return null;
  }
}

/** المسار التاني: Gemini على سيرفر ونس (بيفهم العامية) — الطبقة المجانية ممكن تكون مشغولة. */
async function viaServer(text: string, to: string, from?: string): Promise<string | null> {
  try {
    const { supabase } = await import("@/lib/supabase");
    const { data, error } = await supabase.functions.invoke("translate", { body: { text, target: to, source: from } });
    if (error) return null;
    const out = (data as { ok?: boolean; text?: string })?.text?.trim();
    return out || null;
  } catch {
    return null;
  }
}

/** المسار الثاني: ترجمة مجانية مباشرة (تحتاج إنترنت) لو الخادم مش متاح. */
async function viaFreeApi(text: string, to: string): Promise<string | null> {
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=Autodetect|${gtxCode(to)}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json: { responseData?: { translatedText?: string } } = await res.json();
    const out = json.responseData?.translatedText;
    if (!out || /MYMEMORY WARNING|INVALID/i.test(out)) return null;
    return out;
  } catch {
    return null;
  }
}

export type TranslateResult = { ok: true; text: string } | { ok: false; reason: "empty" | "offline" | "busy" };

/** ترجمة مع سبب الفشل. المصدر اختياري (من الكشف التلقائي لو مش محدد). */
export async function translateDetailed(text: string, to?: string, from?: string): Promise<TranslateResult> {
  const clean = text.trim();
  if (!clean) return { ok: false, reason: "empty" };
  let target = to || (await getTargetLang());
  // لو النص عربي والهدف عربي، «ترجمته» بتبان كأن مفيش حاجة حصلت. فبنترجمه للإنجليزي (إلا لو اختار المستخدم لهجة).
  if (!to && target === "ar" && arabicShare(clean) > 0.5) target = "en";
  const src = from && from !== "auto" ? from : undefined;
  const key = `${target}|${src ?? ""}|${clean}`;
  const c = await loadCache();
  const hit = c.get(key);
  if (hit) { touch(c, key, hit); return { ok: true, text: hit }; }
  const out = isDialect(target) || (src && isDialect(src))
    ? (await viaServer(clean, target, src)) ?? (await viaGtx(clean, target, src && !isDialect(src) ? src : undefined))
    : (await viaGtx(clean, target, src)) ?? (await viaServer(clean, target, src)) ?? (await viaFreeApi(clean, target));
  if (out) { touch(c, key, out); return { ok: true, text: out }; }
  return { ok: false, reason: "offline" };
}

export async function translateText(text: string, to?: string): Promise<string | null> {
  const r = await translateDetailed(text, to);
  return r.ok ? r.text : null;
}
