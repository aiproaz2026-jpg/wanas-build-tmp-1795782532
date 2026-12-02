"""يبني lib/adhkar-data.ts من ملفات الأذكار المحلية (حصن المسلم).
المصدر: /downloads/adhkar/rn0x.json (١٣٢ باب + عدّاد + صوت) و asellam.json (المراجع).
مفيش نص بيتكتب بإيد — كله منقول من الملفات زي ما هو.
"""
import json, re, unicodedata

AR_DIAC = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]")

def norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", s or "")
    s = AR_DIAC.sub("", s)
    s = re.sub(r"[أإآٱ]", "ا", s)
    s = s.replace("ى", "ي").replace("ؤ", "و").replace("ئ", "ي").replace("ة", "ه")
    s = re.sub(r"[^\w\u0600-\u06FF]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()

chapters = json.load(open("/downloads/adhkar/rn0x.json"))
refs = json.load(open("/downloads/adhkar/asellam.json"))

# فهرس المراجع: عنوان مُطبَّع -> قائمة (نص مُطبَّع, مرجع)
by_title = {}
for title, body in refs.items():
    items = body.get("Adhkar") if isinstance(body, dict) else None
    if not items:
        continue
    by_title[norm(title)] = [(norm(it.get("Text", "")), (it.get("Reference") or "").strip()) for it in items]

# فهرس عام لكل النصوص (للبحث لو العنوان مش متطابق)
by_text = {}
for items in by_title.values():
    for nt, r in items:
        if nt and r:
            by_text.setdefault(nt[:60], r)

out = []
matched = 0
total = 0
for ch in chapters:
    title = ch["category"].strip()
    ref_items = by_title.get(norm(title), [])
    items = []
    for it in ch["array"]:
        text = (it.get("text") or "").strip()
        count = int(it.get("count") or 1)
        ref = ""
        nt = norm(text)
        for nref, r in ref_items:
            if nref and (nt.startswith(nref[:40]) or nref.startswith(nt[:40])):
                ref = r
                break
        if not ref:
            ref = by_text.get(nt[:60], "")
        if not ref and ref_items and len(ref_items) == len(ch["array"]):
            ref = ref_items[ch["array"].index(it)][1]
        if ref:
            matched += 1
        total += 1
        items.append({"text": text, "count": count, "ref": ref})
    out.append({"id": int(ch["id"]), "title": title, "items": items})

data = json.dumps(out, ensure_ascii=False, indent=0, separators=(",", ":"))
ts = (
    "/* مولّد بـ scripts/gen_adhkar.py — لا تعدّله بإيد. المصدر: حصن المسلم (نص وعدّاد ومراجع). */\n"
    "export type AdhkarItem = { text: string; count: number; ref: string };\n"
    "export type AdhkarChapter = { id: number; title: string; items: AdhkarItem[] };\n"
    "export const ADHKAR: AdhkarChapter[] = " + data + ";\n"
)
open("/downloads/wanas/src/lib/adhkar-data.ts", "w").write(ts)
print("chapters", len(out), "items", total, "with ref", matched)
