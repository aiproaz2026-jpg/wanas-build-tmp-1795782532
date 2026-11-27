/**
 * مكتبة تأثيرات ونس (قصص + منشورات): ألوان حقيقية بمصفوفات ألوان + طبقات مولّدة بالكود (حبيبات، ثلج، مطر، لمعان، جلتش، تموّج...).
 * كل شيء مولّد محليًا بدون أي ملف خارجي أو تبعية جديدة، فمفيش رخص تتطلب إسناد.
 * نفس المفتاح بيتخزّن في stories.filter / posts.music.filter وبيتشاف عند المشاهدين.
 */
export type Mat = number[]; // 4x5 صف صف (R,G,B,A)
export type FxKind = "vignette" | "grain" | "snow" | "rain" | "sparkle" | "glitch" | "ripple" | "bokeh" | "scan" | "leak" | "stars" | "hearts" | "dust" | "flare" | "sharp";
export type EffectGroup = "hot" | "bw" | "color" | "cine" | "retro" | "night" | "winter" | "wanas" | "fun";

export const ID: Mat = [1,0,0,0,0, 0,1,0,0,0, 0,0,1,0,0, 0,0,0,1,0];
export const satM = (s: number): Mat => { const r = 0.2126, g = 0.7152, b = 0.0722; return [r*(1-s)+s, g*(1-s), b*(1-s), 0, 0, r*(1-s), g*(1-s)+s, b*(1-s), 0, 0, r*(1-s), g*(1-s), b*(1-s)+s, 0, 0, 0,0,0,1,0]; };
export const chM = (r: number, g: number, b: number, off = 0): Mat => [r,0,0,0,off, 0,g,0,0,off, 0,0,b,0,off, 0,0,0,1,0];
export const conM = (c: number): Mat => { const o = 0.5 * (1 - c); return [c,0,0,0,o, 0,c,0,0,o, 0,0,c,0,o, 0,0,0,1,0]; };
export const briM = (o: number): Mat => chM(1, 1, 1, o);
export const hueM = (deg: number): Mat => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [
    0.213 + c*0.787 - s*0.213, 0.715 - c*0.715 - s*0.715, 0.072 - c*0.072 + s*0.928, 0, 0,
    0.213 - c*0.213 + s*0.143, 0.715 + c*0.285 + s*0.140, 0.072 - c*0.072 - s*0.283, 0, 0,
    0.213 - c*0.213 - s*0.787, 0.715 - c*0.715 + s*0.715, 0.072 + c*0.928 + s*0.072, 0, 0,
    0,0,0,1,0,
  ];
};
export const sepiaM: Mat = [0.393,0.769,0.189,0,0, 0.349,0.686,0.168,0,0, 0.272,0.534,0.131,0,0, 0,0,0,1,0];
/** مزج لونين: ظلال تتجه لـ lo وإضاءات تتجه لـ hi (duotone خفيف على مصفوفة). */
export const toneM = (lo: [number, number, number], hi: [number, number, number], amt = 1): Mat => {
  const l = 0.2126, g = 0.7152, b = 0.0722;
  const row = (i: number) => [l*(hi[i]-lo[i])*amt + (1-amt)*(i===0?1:0), g*(hi[i]-lo[i])*amt + (1-amt)*(i===1?1:0), b*(hi[i]-lo[i])*amt + (1-amt)*(i===2?1:0), 0, lo[i]*amt];
  return [...row(0), ...row(1), ...row(2), 0,0,0,1,0];
};
export function mul(a: Mat, b: Mat): Mat {
  const out: number[] = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) {
    let v = 0;
    for (let k = 0; k < 4; k++) v += a[r*5+k] * b[k*5+c];
    if (c === 4) v += a[r*5+4];
    out.push(v);
  }
  return out;
}
const chain = (...ms: Mat[]): Mat => ms.reduce((acc, m) => mul(m, acc), ID);
export const blendM = (m: Mat, t: number): Mat => m.map((v, i) => ID[i] + (v - ID[i]) * t);

export type Effect = { key: string; label: string; group: EffectGroup; swatch: string; m?: Mat; fx?: FxKind[]; en?: string };

export const EFFECT_GROUPS: { key: EffectGroup | "all"; label: string }[] = [
  { key: "all", label: "الكل" },
  { key: "hot", label: "مميز" },
  { key: "bw", label: "أبيض وأسود" },
  { key: "color", label: "ألوان" },
  { key: "cine", label: "سينما" },
  { key: "retro", label: "فنتج" },
  { key: "night", label: "ليلي" },
  { key: "winter", label: "شتوي" },
  { key: "wanas", label: "ونس" },
  { key: "fun", label: "مرح" },
];

const E = (key: string, label: string, group: EffectGroup, swatch: string, m?: Mat, fx?: FxKind[]): Effect => ({ key, label, group, swatch, m, fx });

/** ٦٠+ تأثير. المفاتيح القديمة (warm, cool, ...) متحفوظة لأن قصص قديمة بتستخدمها. */
export const EFFECTS: Effect[] = [
  // مميز
  E("ultra8k", "8K فائق", "hot", "#F2C85B", chain(conM(1.18), satM(1.25), chM(1.03, 1.02, 1.0)), ["sharp", "grain"]),
  E("glitch", "جلتش حقيقي", "hot", "#00F5D4", chain(conM(1.15), satM(1.3)), ["glitch", "scan"]),
  E("ripple", "تموّج", "hot", "#4DA3FF", chain(chM(0.95, 1.02, 1.1), satM(1.2)), ["ripple"]),
  E("snowy", "ثلجي", "hot", "#CFE8FF", chain(chM(0.92, 1.0, 1.12), conM(1.05), satM(0.9)), ["snow"]),
  E("goldenhour", "ساعة ذهبية", "hot", "#FFB347", chain(chM(1.14, 1.03, 0.8), satM(1.25)), ["leak", "dust"]),
  E("dreamy", "حلمي", "hot", "#FF8FB1", chain(conM(0.88), chM(1.06, 0.98, 1.1, 0.04), satM(1.1)), ["bokeh", "sparkle"]),
  E("neonnight", "نيون ليلي", "hot", "#F72585", chain(conM(1.2), satM(1.9), hueM(-12)), ["scan", "bokeh"]),
  E("cleanglow", "نضارة", "hot", "#FFE0C2", chain(briM(0.04), conM(0.96), chM(1.05, 1.02, 1.0), satM(1.08)), ["sparkle"]),
  // أبيض وأسود
  E("bwsoft", "رمادي ناعم", "bw", "#B0B0B0", chain(satM(0), conM(0.9), briM(0.03))),
  E("bwhard", "أسود قوي", "bw", "#222222", chain(satM(0), conM(1.6), briM(-0.04)), ["vignette"]),
  E("bwfade", "رمادي باهت", "bw", "#C8C8C8", chain(satM(0), conM(0.75), briM(0.08))),
  E("bwcool", "رمادي بارد", "bw", "#8FA3B8", chain(satM(0), conM(1.1), chM(0.92, 1.0, 1.1))),
  E("bwwarm", "رمادي دافي", "bw", "#B8A590", chain(satM(0), conM(1.1), chM(1.1, 1.0, 0.88))),
  E("bwgrain", "أبيض وأسود حبيبات", "bw", "#777777", chain(satM(0), conM(1.25)), ["grain", "vignette"]),
  E("bwdark", "أسود داكن", "bw", "#0A0A0A", chain(satM(0), conM(1.35), briM(-0.12)), ["vignette"]),
  // ألوان
  E("warm", "دافي", "color", "#FF9F43", chain(chM(1.1, 1.0, 0.88), satM(1.1))),
  E("cool", "بارد", "color", "#5AA9FF", chain(chM(0.9, 1.0, 1.12), satM(1.05))),
  E("mono", "أبيض وأسود", "bw", "#9E9E9E", satM(0)),
  E("gold", "ذهبي", "color", "#F2C85B", chain(chM(1.12, 1.02, 0.78), satM(1.2))),
  E("rose", "وردي", "color", "#ED5565", chain(chM(1.1, 0.94, 1.0), satM(1.15))),
  E("sunset", "غروب", "color", "#FF6B35", chain(chM(1.15, 0.97, 0.85), satM(1.3))),
  E("ocean", "محيط", "color", "#0093E9", chain(chM(0.85, 1.0, 1.15), satM(1.2))),
  E("forest", "غابة", "color", "#2E8B57", chain(chM(0.93, 1.08, 0.88), satM(1.15))),
  E("mint", "نعناع", "color", "#7FFFD4", chain(chM(0.94, 1.05, 1.03), satM(1.1))),
  E("vivid", "حيوي", "color", "#FF2E63", chain(conM(1.1), satM(1.6))),
  E("dream", "حلم", "color", "#B388FF", chain(conM(0.9), chM(1.05, 0.98, 1.1, 0.03), satM(1.1))),
  E("lavender", "لافندر", "color", "#B388FF", chain(chM(1.02, 0.95, 1.12), satM(1.1), briM(0.02))),
  E("peach", "خوخ", "color", "#FFB199", chain(chM(1.08, 1.0, 0.94), satM(1.05), briM(0.03))),
  E("emerald", "زمرد", "color", "#10B981", chain(chM(0.9, 1.1, 0.95), satM(1.3))),
  E("berry", "توت", "color", "#B5179E", chain(chM(1.05, 0.9, 1.08), satM(1.35))),
  E("hue1", "قوس قزح", "color", "#8E7CFF", chain(hueM(40), satM(1.3))),
  E("hue2", "طيف مقلوب", "color", "#00C2A8", chain(hueM(-50), satM(1.25))),
  // سينما
  E("cinema", "سينما", "cine", "#1F6F8B", chain(chM(1.05, 1.0, 0.94), conM(1.2), satM(0.9))),
  E("tealorange", "تيل وبرتقالي", "cine", "#2A9D8F", toneM([0.0, 0.1, 0.14], [1.0, 0.85, 0.7], 0.5), ["vignette"]),
  E("noirfilm", "نوار فيلم", "bw", "#111111", chain(conM(1.45), satM(0)), ["vignette", "grain"]),
  E("bleach", "بليتش", "cine", "#9AA3A8", chain(conM(1.3), satM(0.45)), ["grain"]),
  E("matte", "مات", "cine", "#8B8F95", chain(conM(0.84), satM(0.88), briM(0.05)), ["vignette"]),
  E("epic", "ملحمي", "cine", "#C9A227", chain(conM(1.25), chM(1.08, 1.0, 0.9), satM(1.15)), ["vignette", "flare"]),
  E("moody", "كئيب هادئ", "cine", "#3C4A5C", chain(chM(0.9, 0.97, 1.05), conM(1.1), satM(0.8), briM(-0.03)), ["vignette"]),
  E("blockbuster", "بلوك باستر", "cine", "#0E7C86", toneM([0.0, 0.08, 0.12], [1.0, 0.82, 0.64], 0.65), ["vignette", "flare"]),
  E("fade", "باهت", "cine", "#CFCFCF", chain(chM(1, 1, 1, 0.06), conM(0.82), satM(0.85))),
  E("noir", "نوار", "bw", "#111111", chain(conM(1.4), satM(0))),
  // فنتج
  E("vintage", "قديم", "retro", "#B08D57", chain(conM(0.92), sepiaM)),
  E("polaroid", "بولارويد", "retro", "#D9C7A1", chain(conM(0.9), chM(1.08, 1.02, 0.9, 0.02), satM(0.85)), ["vignette", "grain"]),
  E("film90", "فيلم التسعينات", "retro", "#C98F5A", chain(chM(1.1, 1.0, 0.85), conM(1.05), satM(1.1)), ["grain", "dust"]),
  E("vhs", "VHS", "retro", "#6C63FF", chain(conM(1.1), satM(1.2), chM(1.02, 0.96, 1.08)), ["glitch", "scan", "grain"]),
  E("sepia", "سيبيا", "retro", "#8B6B3E", sepiaM, ["vignette"]),
  E("kodak", "كوداك", "retro", "#E8A33D", chain(chM(1.12, 1.0, 0.82), conM(1.1), satM(1.15)), ["grain"]),
  E("lomo", "لومو", "retro", "#7B2FF7", chain(conM(1.3), satM(1.4), chM(1.0, 1.05, 0.95)), ["vignette"]),
  E("faded70", "سبعينات", "retro", "#C28B49", chain(conM(0.86), chM(1.1, 1.0, 0.82), satM(0.9)), ["grain", "leak"]),
  // ليلي
  E("night", "ليلي", "night", "#1A1A2E", chain(chM(0.85, 0.9, 1.12, -0.03), conM(1.1))),
  E("midnight", "منتصف الليل", "night", "#0B1B3A", chain(chM(0.78, 0.9, 1.2, -0.04), conM(1.15), satM(0.9)), ["stars"]),
  E("neon", "نيون", "night", "#00F5D4", chain(conM(1.15), satM(1.8)), ["scan"]),
  E("cyber", "سايبر", "night", "#F72585", toneM([0.08, 0.0, 0.22], [0.2, 1.0, 0.95], 0.55), ["glitch", "scan"]),
  E("citylights", "أضواء المدينة", "night", "#FFB347", chain(conM(1.2), chM(1.08, 1.0, 1.05), satM(1.2)), ["bokeh"]),
  E("starry", "نجوم", "night", "#7AB8FF", chain(chM(0.85, 0.92, 1.15), conM(1.1)), ["stars", "sparkle"]),
  // شتوي
  E("frost", "صقيع", "winter", "#BFE3FF", chain(chM(0.88, 1.0, 1.15), satM(0.8), briM(0.03)), ["snow", "vignette"]),
  E("blizzard", "عاصفة ثلجية", "winter", "#E6F2FF", chain(chM(0.92, 1.0, 1.1), conM(0.95), briM(0.05)), ["snow", "snow"]),
  E("rainy", "مطر", "winter", "#5C7A99", chain(chM(0.9, 0.97, 1.05), satM(0.7), conM(1.05)), ["rain"]),
  E("cozy", "دافي شتوي", "winter", "#E08E5B", chain(chM(1.1, 1.0, 0.85), satM(1.1), briM(0.02)), ["bokeh"]),
  // ونس
  E("ramadan", "رمضان", "wanas", "#F2C85B", chain(chM(1.1, 1.02, 0.82), satM(1.15)), ["stars", "bokeh"]),
  E("wanasgold", "ذهب ونس", "wanas", "#D4A017", toneM([0.08, 0.05, 0.02], [1.0, 0.88, 0.6], 0.55), ["sparkle", "vignette"]),
  E("nile", "نيل", "wanas", "#2AA5A1", chain(chM(0.9, 1.04, 1.06), satM(1.2)), ["leak"]),
  E("desert", "صحرا", "wanas", "#D9A066", chain(chM(1.12, 1.02, 0.82), satM(1.1), conM(1.05)), ["dust", "leak"]),
  E("cairo", "ليالي القاهرة", "wanas", "#F5A623", chain(conM(1.15), chM(1.08, 1.0, 0.94), satM(1.2)), ["bokeh", "vignette"]),
  E("eid", "عيد", "wanas", "#FF5E9C", chain(satM(1.4), conM(1.05)), ["sparkle", "hearts"]),
  // مرح
  E("popart", "بوب آرت", "fun", "#FF2E63", chain(conM(1.5), satM(2.0)), []),
  E("candy", "حلوى", "fun", "#FF8FD0", chain(chM(1.06, 0.98, 1.08), satM(1.5), briM(0.04)), ["sparkle"]),
  E("lovely", "حب", "fun", "#FF5C8A", chain(chM(1.1, 0.94, 1.0), satM(1.3)), ["hearts"]),
  E("party", "حفلة", "fun", "#B388FF", chain(satM(1.6), conM(1.1)), ["sparkle", "bokeh"]),
  E("invert", "نيجاتيف", "fun", "#444444", [-1,0,0,0,1, 0,-1,0,0,1, 0,0,-1,0,1, 0,0,0,1,0]),
  E("dusk", "شفق", "fun", "#7B2FF7", toneM([0.12, 0.0, 0.28], [1.0, 0.6, 0.4], 0.5), ["leak"]),
];

export const EFFECT_MAP: Record<string, Effect> = Object.fromEntries(EFFECTS.map((e) => [e.key, e]));
export const effectMatrix = (key: string): Mat | undefined => EFFECT_MAP[key]?.m;
export const effectFx = (key?: string | null): FxKind[] => (key ? EFFECT_MAP[key]?.fx ?? [] : []);

/** مصادر وتراخيص: كل التأثيرات مولّدة بالكود داخل المشروع (لا يوجد أي ملف خارجي مضمّن). Skia (MIT) للشيدر. */
export const EFFECT_SOURCES = [
  { name: "تأثيرات ونس (كود + SkSL shader)", license: "ملك المشروع", url: "" },
  { name: "@shopify/react-native-skia", license: "MIT", url: "https://github.com/Shopify/react-native-skia" },
];
