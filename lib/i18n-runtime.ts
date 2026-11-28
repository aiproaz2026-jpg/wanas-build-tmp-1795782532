/**
 * طبقة ترجمة وقت التشغيل: بتترجم النصوص العربية الثابتة (Text / TextInput placeholder / Alert)
 * من الكتالوج حسب لغة الواجهة. الترتيب: اللغة المختارة ← الإنجليزي ← العربي الأصلي.
 * مفيش مفاتيح خام بتظهر أبدًا.
 *
 * القواميس بتتحمّل كسول: اللغة الحالية + الإنجليزي (احتياطي) بس، مش الـ62 كلهم.
 */
import { Alert } from "react-native";
import { getDict } from "./i18n-catalog/dicts";

const AR = /[؀-ۿ]/;
let current = "ar";
// حزم اللغات المحمّلة وقت التشغيل (من Supabase Storage) بتغطي على المضمّنة، والإنجليزي احتياطي لكل نص.
type Pat = { re: RegExp; to: string };
const patCache: Record<string, Pat[]> = {};
const PACKS: Record<string, Record<string, string>> = {};
const MERGED: Record<string, Record<string, string>> = {};
// قاموس اللغة بيتحمّل أول ما تتطلب بس (getDict) — مش كل الـ62 قاموس عند الإقلاع.
const merged = (lang: string) => (MERGED[lang] ??= { ...(getDict(lang) ?? {}), ...(PACKS[lang] ?? {}) });
const sig = (x: string) => [...x.matchAll(/\{\d+\}|%[sd]|\p{Extended_Pictographic}/gu)].map((m) => m[0]).sort().join("|");
/** يطبّق حزمة {عربي: ترجمة}. أي إدخال بيفقد {0} أو %s أو إيموجي بيتتجاهل. بيرجّع عدد الإدخالات المقبولة. */
export function applyPack(lang: string, pack: unknown): number {
  if (!pack || typeof pack !== "object") return 0;
  const ok: Record<string, string> = {};
  for (const [k, v] of Object.entries(pack as Record<string, unknown>)) {
    if (typeof v === "string" && v.trim() && AR.test(k) && sig(k) === sig(v)) ok[k] = v;
  }
  PACKS[lang] = ok;
  delete MERGED[lang];
  delete patCache[lang];
  MEMO.clear();
  return Object.keys(ok).length;
}

export function setRuntimeLang(l: string) {
  if (l !== current) MEMO.clear();
  current = l;
}
export function getRuntimeLang() { return current; }

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function patterns(lang: string): Pat[] {
  if (patCache[lang]) return patCache[lang];
  const d = merged(lang);
  const list: Pat[] = [];
  for (const [k, v] of Object.entries(d)) {
    if (!/\{\d+\}/.test(k)) continue;
    const parts = k.split(/\{\d+\}/).map(esc);
    list.push({ re: new RegExp("^" + parts.join("([\\s\\S]*?)") + "$"), to: v });
  }
  // الأطول أولًا عشان الأنماط الأخص تكسب
  list.sort((a, b) => b.re.source.length - a.re.source.length);
  return (patCache[lang] = list);
}

function lookup(lang: string, s: string): string | undefined {
  const d = merged(lang);
  if (d[s] !== undefined) return d[s];
  for (const p of patterns(lang)) {
    const m = p.re.exec(s);
    if (m) {
      return p.to.replace(/\{(\d+)\}/g, (_x, i) => m[Number(i) + 1] ?? "");
    }
  }
  return undefined;
}

/**
 * كاش نتائج الترجمة: النص الواحد بيتترجم مرة واحدة لكل لغة. من غيره كل نص مالوش
 * ترجمة كان بيلف على ~180 نمط {0} (regex) في كل رندر — وده اللي كان بيخلّي
 * التمرير والكتابة تقيلين على أي لغة غير العربي.
 */
const MEMO = new Map<string, string>();
const MEMO_MAX = 4000;

/** يترجم نص واحد. لو مفيش ترجمة بيرجّع الأصلي (العربي) بعد تجربة الإنجليزي. */
export function tr(s: string): string {
  if (current === "ar" || typeof s !== "string" || !AR.test(s)) return s;
  const key = current + "\u0000" + s;
  const cached = MEMO.get(key);
  if (cached !== undefined) return cached;
  const norm = s.replace(/\s+/g, " ").trim();
  const hit = lookup(current, norm) ?? (current !== "en" ? lookup("en", norm) : undefined);
  let out = s;
  if (hit !== undefined) {
    const lead = /^\s*/.exec(s)![0];
    const trail = /\s*$/.exec(s)![0];
    out = lead + hit + trail;
  }
  if (MEMO.size >= MEMO_MAX) MEMO.clear();
  MEMO.set(key, out);
  return out;
}

function trChildren(c: any): any {
  if (typeof c === "string") return tr(c);
  if (Array.isArray(c)) {
    if (c.every((x) => typeof x === "string" || typeof x === "number")) {
      const joined = c.join("");
      const t = tr(joined);
      if (t !== joined) return t;
    }
    return c.map((x) => (typeof x === "string" ? tr(x) : x));
  }
  return c;
}

let installed = false;
/** بيركّب الـshim مرة واحدة. بيتنادى من app/_layout.tsx. */
export function installRuntimeI18n() {
  if (installed) return;
  installed = true;
  try {
    const RN = require("react-native");
    const TextT = RN.Text;
    const InputT = RN.TextInput;
    const wrap = (name: "jsx" | "jsxs" | "jsxDEV", mod: any) => {
      const orig = mod?.[name];
      if (typeof orig !== "function") return;
      mod[name] = function (type: any, props: any, ...rest: any[]) {
        if (current !== "ar" && props) {
          if (type === TextT && props.children !== undefined) {
            const c = trChildren(props.children);
            if (c !== props.children) props = { ...props, children: c };
          } else if (type === InputT && typeof props.placeholder === "string") {
            const p = tr(props.placeholder);
            if (p !== props.placeholder) props = { ...props, placeholder: p };
          }
        }
        return orig.call(this, type, props, ...rest);
      };
    };
    // require ثابتة (metro بيرفض require(id) الديناميكي)
    const mods: unknown[] = [];
    try { mods.push(require("react/jsx-runtime")); } catch { /* اختياري */ }
    try { mods.push(require("react/jsx-dev-runtime")); } catch { /* اختياري */ }
    // البيلد بيطلّع JSX على nativewind (react-native-css-interop) مش react مباشرة
    try { mods.push(require("react-native-css-interop/jsx-runtime")); } catch { /* اختياري */ }
    try { mods.push(require("react-native-css-interop/jsx-dev-runtime")); } catch { /* اختياري */ }
    for (const m of mods) {
      try { wrap("jsx", m); wrap("jsxs", m); wrap("jsxDEV", m); } catch { /* اختياري */ }
    }
    const origAlert = ((...a: Parameters<typeof Alert.alert>) => (require("./dialog") as { designedAlert: typeof Alert.alert }).designedAlert(...a)) as typeof Alert.alert;
    Alert.alert = ((title: string, message?: string, buttons?: any[], opts?: any) =>
      origAlert(
        tr(title),
        typeof message === "string" ? tr(message) : message,
        buttons?.map((b) => (b && typeof b.text === "string" ? { ...b, text: tr(b.text) } : b)),
        opts,
      )) as typeof Alert.alert;
  } catch {
    /* لو فشل التركيب، التطبيق يفضل بالعربي */
  }
}
