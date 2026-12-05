// يستخرج كل النصوص العربية الثابتة من الكود → lib/i18n-catalog/ar.json (قائمة فريدة)
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
const AR = /[؀-ۿ]/;
const out = new Set();
function walk(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    if (["node_modules", ".expo", "dev", "i18n-catalog"].includes(f.name)) continue;
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p);
    else if (/\.tsx?$/.test(f.name) && !/i18n(-extra|-world|-runtime)?\.tsx?$/.test(f.name) && !["world-cities-data.ts","adhkar-data.ts","hadith-data.ts","quran-duas-data.ts","hadith-books.ts","deen-corpus.ts","quran-duas-extra.ts","names-allah.ts","ruqya-data.ts","ism-data.ts"].includes(f.name)) scan(p);
  }
}
let src = "";
function add(s, node) {
  s = s.replace(/\s+/g, " ").trim();
  if (!s || !AR.test(s) || s.length > 400) return;
  if (node) { // سطر فيه i18n-ignore = نص بيانات مش واجهة (زي جسم رسالة أو regex replace)
    const line = src.slice(src.lastIndexOf("\n", node.getStart()) + 1, src.indexOf("\n", node.getStart()));
    if (line.includes("i18n-ignore")) return;
  }
  out.add(s);
}
function scan(p) {
  src = fs.readFileSync(p, "utf8");
  const sf = ts.createSourceFile(p, src, ts.ScriptTarget.Latest, true, p.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  (function v(n) {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) add(n.text, n);
    else if (ts.isJsxText(n)) add(n.text, n);
    else if (ts.isTemplateExpression(n)) {
      let pat = n.head.text, i = 0;
      for (const sp of n.templateSpans) { pat += "{" + i++ + "}" + sp.literal.text; }
      add(pat, n); // نمط فيه {0} {1} مكان القيم الديناميكية
    }
    ts.forEachChild(n, v);
  })(sf);
}
for (const d of ["app", "components", "lib", "constants"]) if (fs.existsSync(d)) walk(d);
const arr = [...out].sort();
fs.mkdirSync("lib/i18n-catalog", { recursive: true });
if (process.env.I18N_DRY) { fs.writeFileSync(process.env.I18N_DRY, JSON.stringify(arr)); } else fs.writeFileSync("lib/i18n-catalog/ar.json", JSON.stringify(arr, null, 0));
console.log(arr.length, "strings;", arr.join("").length, "chars");
