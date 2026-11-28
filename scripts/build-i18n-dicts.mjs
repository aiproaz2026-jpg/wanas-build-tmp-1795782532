// يبني lib/i18n-catalog/dict/<lang>.json ({ نص عربي: ترجمة }) + dicts.ts من ar.json والـparts.
// يتأكد إن كل {0} {1} والإيموجي والأرقام موجودة في الترجمة، وإلا بيسقط الإدخال (يرجع للإنجليزي).
import fs from "node:fs";
import path from "node:path";
const C = "lib/i18n-catalog";
const ar = [...JSON.parse(fs.readFileSync(`${C}/ar.json`, "utf8")), ...JSON.parse(fs.readFileSync(`${C}/parts/ar.new.json`, "utf8"))];
const CHUNK = 250;
const rd = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null);
const sig = (s) => [...s.matchAll(/\{\d+\}|%[sd]|\p{Extended_Pictographic}/gu)].map((m) => m[0]).sort().join("|");
const out = {}; const stats = {};
const langs = new Set(fs.readdirSync(`${C}/parts`).map((f) => f.split(".")[0]).filter((l) => l !== "ar"));
for (const l of langs) {
  const arr = new Array(ar.length).fill(null);
  for (let c = 0; c < 8; c++) { const p = rd(`${C}/parts/${l}.${c}.json`); if (p) p.forEach((v, i) => { if (c * CHUNK + i < 1902) arr[c * CHUNK + i] = v; }); }
  const n = rd(`${C}/parts/${l}.new.json`); if (n) n.forEach((v, i) => (arr[1902 + i] = v));
  const full = rd(`${C}/parts/${l}.json`); // خريطة كاملة { عربي: ترجمة } لو موجودة
  const d = {}; let bad = 0;
  ar.forEach((a, i) => { const v = arr[i] ?? full?.[a]; if (typeof v !== "string" || !v.trim()) return; if (sig(a) !== sig(v)) { bad++; return; } d[a] = v; });
  if (full) for (const [a, v] of Object.entries(full)) if (!(a in d) && typeof v === "string" && v.trim() && sig(a) === sig(v) && ar.includes(a)) d[a] = v;
  const prev = rd(`${C}/dict/${l}.json`) ?? {}; // ترجمات اتضافت مباشرة في dict (مساعدين) ما نمسحهاش
  for (const [a, v] of Object.entries(prev)) if (!(a in d) && ar.includes(a) && typeof v === "string" && v.trim() && sig(a) === sig(v)) d[a] = v;
  out[l] = d; stats[l] = { done: Object.keys(d).length, total: ar.length, droppedPlaceholder: bad };
}
fs.mkdirSync(`${C}/dict`, { recursive: true });
for (const [l, d] of Object.entries(out)) fs.writeFileSync(`${C}/dict/${l}.json`, JSON.stringify(d));
const ls = Object.keys(out).sort();
{ // dicts.ts كسول: القالب فيه LOADERS؛ بنبدّل الأسطر بس
  const t = fs.readFileSync("scripts/dicts.lazy.template.ts", "utf8");
  const a = t.indexOf("const LOADERS"); const b = t.indexOf("};", a) + 2;
  fs.writeFileSync(`${C}/dicts.ts`, t.slice(0, a) + "const LOADERS: Record<string, () => Dict> = {\n" + ls.map((l) => `  ${JSON.stringify(l)}: () => require("./dict/${l}.json"),`).join("\n") + "\n};" + t.slice(b));
}
fs.writeFileSync(`${C}/stats.json`, JSON.stringify(stats, null, 1));
console.log(stats);
