// يولّد lib/i18n-catalog/parts/<lang>.json ({ عربي: ترجمة }) بترجمة آلية مجانية (gtx) من الإنجليزي. بيحمي {0} و%s.
// الاستعمال: node scripts/machine-translate.mjs ur fa tr ...   (بعده: node scripts/build-i18n-dicts.mjs)
import fs from "node:fs";
const C = "lib/i18n-catalog";
const ar = [...JSON.parse(fs.readFileSync(`${C}/ar.json`, "utf8")), ...JSON.parse(fs.readFileSync(`${C}/parts/ar.new.json`, "utf8"))];
const en = JSON.parse(fs.readFileSync(`${C}/dict/en.json`, "utf8"));
const GTX = { fil: "tl", zh: "zh-CN", he: "iw", no: "no" };
const SEP = "\n";
const protect = (s) => s.replace(/\{(\d+)\}/g, "XQ$1X").replace(/%s/g, "XQSX");
const restore = (s) => s.replace(/XQ\s?(\d+)\s?X/gi, "{$1}").replace(/XQSX/gi, "%s");
async function call(text, tl) {
  for (let a = 0; a < 4; a++) {
    try {
      const r = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${tl}&dt=t`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "q=" + encodeURIComponent(text) });
      if (r.ok) { const j = await r.json(); return (j[0] ?? []).map((x) => x[0]).join(""); }
      if (r.status === 429) await new Promise((x) => setTimeout(x, 3000 * (a + 1)));
    } catch { await new Promise((x) => setTimeout(x, 1500)); }
  }
  return null;
}
for (const lang of process.argv.slice(2)) {
  const tl = GTX[lang] ?? lang;
  const keys = ar.filter((k) => en[k]);
  const out = {}; let batch = [], len = 0, ok = 0;
  const flush = async () => {
    if (!batch.length) return;
    const res = await call(batch.map((k) => protect(en[k]).replace(/\n/g, " ")).join(SEP), tl);
    const lines = res ? res.split("\n") : null;
    if (lines && lines.length === batch.length) { batch.forEach((k, i) => { const v = restore(lines[i]).trim(); if (v) { out[k] = v; ok++; } }); }
    else if (res) { for (const k of batch) { const one = await call(protect(en[k]), tl); if (one) { out[k] = restore(one.trim()); ok++; } } }
    batch = []; len = 0;
  };
  for (const k of keys) { const t = protect(en[k]); if (len + t.length > 1500) await flush(); batch.push(k); len += t.length + 1; }
  await flush();
  fs.writeFileSync(`${C}/parts/${lang}.json`, JSON.stringify(out));
  console.log(lang, ok, "/", keys.length);
}
