// مولَّد بـscripts/build-i18n-dicts.mjs — لا تعدّله يدويًا
//
// تحميل كسول: كل قاموس لغة بيتحمّل أول ما تتطلب بس (getDict)، مش الـ62 مع بعض عند
// الإقلاع. قبل كده كان كل القواميس بتتحمّل مع بعض (~19 ميجا JSON، ~214 ألف مفتاح)
// وده كان بيأخّر أول شاشة. لو أعدت توليد الملف بالسكربت، لازم يطلّع نفس الشكل ده:
// LOADERS + getDict + CATALOG.
export type Dict = Record<string, string>;

/** كل قاموس وطريقة تحميله. الـrequire جوّه دالة: الموديول ما بيتقيّمش غير لما نطلب اللغة دي. */
const LOADERS: Record<string, () => Dict> = {
  "af": () => require("./dict/af.json"),
  "am": () => require("./dict/am.json"),
  "az": () => require("./dict/az.json"),
  "bg": () => require("./dict/bg.json"),
  "bn": () => require("./dict/bn.json"),
  "ckb": () => require("./dict/ckb.json"),
  "cs": () => require("./dict/cs.json"),
  "da": () => require("./dict/da.json"),
  "de": () => require("./dict/de.json"),
  "el": () => require("./dict/el.json"),
  "en": () => require("./dict/en.json"),
  "es": () => require("./dict/es.json"),
  "fa": () => require("./dict/fa.json"),
  "fi": () => require("./dict/fi.json"),
  "fil": () => require("./dict/fil.json"),
  "fr": () => require("./dict/fr.json"),
  "gu": () => require("./dict/gu.json"),
  "ha": () => require("./dict/ha.json"),
  "he": () => require("./dict/he.json"),
  "hi": () => require("./dict/hi.json"),
  "hr": () => require("./dict/hr.json"),
  "hu": () => require("./dict/hu.json"),
  "hy": () => require("./dict/hy.json"),
  "id": () => require("./dict/id.json"),
  "it": () => require("./dict/it.json"),
  "ja": () => require("./dict/ja.json"),
  "ka": () => require("./dict/ka.json"),
  "kk": () => require("./dict/kk.json"),
  "km": () => require("./dict/km.json"),
  "kn": () => require("./dict/kn.json"),
  "ko": () => require("./dict/ko.json"),
  "ml": () => require("./dict/ml.json"),
  "mr": () => require("./dict/mr.json"),
  "ms": () => require("./dict/ms.json"),
  "my": () => require("./dict/my.json"),
  "ne": () => require("./dict/ne.json"),
  "nl": () => require("./dict/nl.json"),
  "no": () => require("./dict/no.json"),
  "pa": () => require("./dict/pa.json"),
  "pl": () => require("./dict/pl.json"),
  "ps": () => require("./dict/ps.json"),
  "pt": () => require("./dict/pt.json"),
  "ro": () => require("./dict/ro.json"),
  "ru": () => require("./dict/ru.json"),
  "sd": () => require("./dict/sd.json"),
  "si": () => require("./dict/si.json"),
  "sk": () => require("./dict/sk.json"),
  "so": () => require("./dict/so.json"),
  "sr": () => require("./dict/sr.json"),
  "sv": () => require("./dict/sv.json"),
  "sw": () => require("./dict/sw.json"),
  "ta": () => require("./dict/ta.json"),
  "te": () => require("./dict/te.json"),
  "th": () => require("./dict/th.json"),
  "tr": () => require("./dict/tr.json"),
  "uk": () => require("./dict/uk.json"),
  "ur": () => require("./dict/ur.json"),
  "uz": () => require("./dict/uz.json"),
  "vi": () => require("./dict/vi.json"),
  "yo": () => require("./dict/yo.json"),
  "zh": () => require("./dict/zh.json"),
  "zu": () => require("./dict/zu.json"),
};

const CACHE: Record<string, Dict> = {};

/** قاموس لغة واحدة، بيتحمّل مرة واحدة بس. العربي مالوش قاموس — النص العربي هو الأصل. */
export function getDict(lang: string): Dict | undefined {
  if (!lang || lang === "ar") return undefined;
  const cached = CACHE[lang];
  if (cached) return cached;
  const load = LOADERS[lang];
  if (!load) return undefined;
  const loaded = load() as Dict & { default?: Dict };
  const dict = loaded && loaded.default ? loaded.default : (loaded as Dict);
  CACHE[lang] = dict;
  return dict;
}

/** اللغات اللي عندها قاموس مضمّن. */
export const DICT_LANGS: string[] = Object.keys(LOADERS);

/**
 * نفس شكل الكائن القديم للي بيقرأ القواميس كلها (الاختبارات)، لكن كل لغة بتتحمّل
 * لحظة ما تتقرأ. كود التطبيق بيستخدم getDict عشان ما يحمّلش غير لغة واحدة.
 */
export const CATALOG: Record<string, Dict> = {};
for (const lang of DICT_LANGS) {
  Object.defineProperty(CATALOG, lang, {
    enumerable: true,
    configurable: true,
    get: () => getDict(lang) as Dict,
  });
}
