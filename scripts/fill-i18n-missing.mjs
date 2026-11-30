import fs from "node:fs";
const C = "lib/i18n-catalog";
const en = JSON.parse(fs.readFileSync(`${C}/dict/en.json`, "utf8"));
const sig = (s) => [...s.matchAll(/\{\d+\}|%[sd]|\p{Extended_Pictographic}/gu)].map((m) => m[0]).sort().join("|");
const protect = (s) => s.replace(/\{(\d+)\}/g, "XQ$1X");
const restore = (s) => s.replace(/XQ\s?(\d+)\s?X/gi, "{$1}");
const GTX = { fil: "tl", zh: "zh-CN", he: "iw", no: "no" };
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
const langs = fs.readdirSync(`${C}/dict`).map((f) => f.replace(".json", "")).filter((l) => !["ar", "en", "fr"].includes(l));
let total = 0;
for (const l of langs) {
  const p = `${C}/dict/${l}.json`; const d = JSON.parse(fs.readFileSync(p, "utf8"));
  const ONLY = process.env.ONLY ? new Set(JSON.parse(process.env.ONLY)) : null;
  const miss = Object.keys(en).filter((k) => !d[k] && (!ONLY || ONLY.has(k)));
  if (!miss.length || miss.length > 400) continue;
  const tl = GTX[l] ?? l;
  for (let i = 0; i < miss.length; i += 40) {
    const batch = miss.slice(i, i + 40);
    const res = await call(batch.map((k) => protect(en[k]).replace(/\n/g, " ")).join("\n"), tl);
    const lines = res ? res.split("\n") : [];
    if (lines.length === batch.length) batch.forEach((k, j) => { const v = restore(lines[j]).trim(); if (v && sig(v) === sig(k)) { d[k] = v; total++; } });
    else for (const k of batch) { const one = await call(protect(en[k]), tl); if (one) { const v = restore(one.trim()); if (sig(v) === sig(k)) { d[k] = v; total++; } } }
  }
  fs.writeFileSync(p, JSON.stringify(d));
}
console.log("filled", total);
