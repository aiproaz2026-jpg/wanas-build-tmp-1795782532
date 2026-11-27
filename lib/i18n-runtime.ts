/**
 * طبقة ترجمة وقت التشغيل: بتترجم النصوص العربية الثابتة (Text / TextInput placeholder / Alert)
 * من الكتالوج حسب لغة الواجهة. الترتيب: اللغة المختارة ← الإنجليزي ← العربي الأصلي.
 * مفيش مفاتيح خام بتظهر أبدًا.
 */
import { Alert } from "react-native";
import { CATALOG } from "./i18n-catalog/dicts";

const AR = /[؀-ۿ]/;
let current = "ar";
type Pat = { re: RegExp; to: string };
const patCache: Record<string, Pat[]> = {};

export function setRuntimeLang(l: string) { current = l; }
export function getRuntimeLang() { return current; }

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function patterns(lang: string): Pat[] {
  if (patCache[lang]) return patCache[lang];
  const d = CATALOG[lang] ?? {};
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
  const d = CATALOG[lang];
  if (d && d[s] !== undefined) return d[s];
  for (const p of patterns(lang)) {
    const m = p.re.exec(s);
    if (m) {
      return p.to.replace(/\{(\d+)\}/g, (_x, i) => m[Number(i) + 1] ?? "");
    }
  }
  return undefined;
}

/** يترجم نص واحد. لو مفيش ترجمة بيرجّع الأصلي (العربي) بعد تجربة الإنجليزي. */
export function tr(s: string): string {
  if (current === "ar" || typeof s !== "string" || !AR.test(s)) return s;
  const norm = s.replace(/\s+/g, " ").trim();
  const hit = lookup(current, norm) ?? (current !== "en" ? lookup("en", norm) : undefined);
  if (hit === undefined) return s;
  const lead = /^\s*/.exec(s)![0];
  const trail = /\s*$/.exec(s)![0];
  return lead + hit + trail;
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
    for (const id of ["react/jsx-runtime", "react/jsx-dev-runtime"]) {
      try {
        const m = require(id);
        wrap("jsx", m); wrap("jsxs", m); wrap("jsxDEV", m);
      } catch { /* اختياري */ }
    }
    const origAlert = Alert.alert.bind(Alert);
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
