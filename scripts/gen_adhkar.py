"""يبني lib/adhkar-data.ts من ملف حصن المسلم (asellam.json) — المصدر الكامل.
١٣٣ باب / ٣٠٢ ذكر، كل ذكر بنصه وعدّاده ومرجعه زي ما هو في الملف (مفيش نص مكتوب بإيد).
مفيش دمج ولا فلترة: كل عنصر في الملف بيتحوّل لعنصر في التطبيق.
"""
import json

src = json.load(open("/downloads/adhkar/asellam.json"))

out = []
total = 0
for i, (title, body) in enumerate(src.items(), start=1):
    items = []
    for it in (body.get("Adhkar") or []):
        text = (it.get("Text") or "").strip()
        if not text:
            continue
        items.append({
            "text": text,
            "count": int(it.get("Count") or 1),
            "ref": (it.get("Reference") or "").strip(),
        })
    total += len(items)
    out.append({"id": i, "title": title.strip(), "items": items})

data = json.dumps(out, ensure_ascii=False, indent=0, separators=(",", ":"))
ts = (
    "/* مولّد بـ scripts/gen_adhkar.py — لا تعدّله بإيد.\n"
    "   المصدر: حصن المسلم (asellam.json) — ١٣٣ باب / ٣٠٢ ذكر، النص والعدّاد والمرجع زي ما هم في الملف. */\n"
    "export type AdhkarItem = { text: string; count: number; ref: string };\n"
    "export type AdhkarChapter = { id: number; title: string; items: AdhkarItem[] };\n"
    "export const ADHKAR: AdhkarChapter[] = " + data + ";\n"
)
open("/downloads/wanas/src/lib/adhkar-data.ts", "w").write(ts)
print("chapters", len(out), "items", total)
