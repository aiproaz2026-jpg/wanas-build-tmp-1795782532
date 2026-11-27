import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * الترجمة الحقيقية داخل ونس.
 * تستخدم نقطة ترجمة عامة مجانية (MyMemory) عبر fetch، بدون مفاتيح في التطبيق.
 * لو الشبكة وقعت أو الخدمة رجّعت خطأ، ترجع null والتطبيق يقول للمستخدم إن الترجمة مش متاحة.
 */

const LANG_KEY = "wanas.translate.lang";
export const LANG_OPTIONS: { code: string; label: string }[] = [
  { code: "en", label: "الإنجليزي" },
  { code: "ar", label: "العربي" },
  { code: "fr", label: "الفرنسي" },
  { code: "es", label: "الإسباني" },
  { code: "de", label: "الألماني" },
  { code: "tr", label: "التركي" },
  { code: "ur", label: "الأوردو" },
  { code: "hi", label: "الهندي" },
  { code: "ru", label: "الروسي" },
  { code: "id", label: "الإندونيسي" },
];

let cachedLang: string | null = null;
export function setTargetLang(code: string) {
  cachedLang = code;
  AsyncStorage.setItem(LANG_KEY, code).catch(() => {});
}
export async function getTargetLang(): Promise<string> {
  if (cachedLang) return cachedLang;
  const stored = await AsyncStorage.getItem(LANG_KEY).catch(() => null);
  cachedLang = stored || "en";
  return cachedLang;
}
export function targetLangLabel(): string {
  const code = cachedLang || "en";
  return LANG_OPTIONS.find((l) => l.code === code)?.label ?? "الإنجليزي";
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
async function viaGtx(text: string, to: string): Promise<string | null> {
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${to}&dt=t&q=${encodeURIComponent(text.slice(0, 1800))}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = (await res.json()) as [Array<[string]>, unknown, string];
    const out = (json[0] ?? []).map((x) => x[0]).join("").trim();
    const src = json[2];
    if (src === to) return text;
    return out || null;
  } catch {
    return null;
  }
}

/** المسار التاني: Gemini على سيرفر ونس (بيفهم العامية) — الطبقة المجانية ممكن تكون مشغولة. */
async function viaServer(text: string, to: string): Promise<string | null> {
  try {
    const { supabase } = await import("@/lib/supabase");
    const { data, error } = await supabase.functions.invoke("translate", { body: { text, target: to } });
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
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=Autodetect|${to}`;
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

export async function translateText(text: string, to?: string): Promise<string | null> {
  const clean = text.trim();
  if (!clean) return null;
  const target = to || (await getTargetLang());
  const key = `${target}|${clean}`;
  const c = await loadCache();
  const hit = c.get(key);
  if (hit) { touch(c, key, hit); return hit; }
  const out = (await viaGtx(clean, target)) ?? (await viaServer(clean, target)) ?? (await viaFreeApi(clean, target));
  if (out) touch(c, key, out);
  return out;
}
