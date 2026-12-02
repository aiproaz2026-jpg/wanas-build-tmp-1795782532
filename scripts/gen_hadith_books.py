"""يبني lib/hadith-books.ts من sahih al-Bukhari / Muslim (/downloads/adhkar/*.json).
كل عنصر = قول النبي ﷺ بنصه حرفيًا (اللي بين علامتي التنصيص في المصدر)، مع الكتاب ورقم الحديث. مفيش نص مكتوب بإيد.
الاختيار بالآلة: الأدعية = المقتبس اللي بيبدأ بـ«اللهم/رب/…» في أبواب الدعاء؛ المواضيع = أبواب الكتاب + كلمات مفتاحية. نسخة التحقق: scripts/verify_hadith_books.py
"""
import json, re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from gen_hadith import load, num_of, clean

TASH = re.compile(r"[\u0617-\u061A\u064B-\u0652\u0670\u0640]")
def bare(t):
    t = TASH.sub("", t)
    return t.replace("أ","ا").replace("إ","ا").replace("آ","ا").replace("ى","ي").replace("ة","ه")

NAMES = {"bukhari": "صحيح البخاري", "muslim": "صحيح مسلم"}
# أبواب الدعاء/الذكر: بخاري كتاب 80 (الدعوات)، 79 (الاستئذان فيه السلام)، مسلم كتاب 48 (الذكر والدعاء)
DUA_BOOKS = {"bukhari": None, "muslim": None}
def section_of(book, sections, h):
    if book == "bukhari":
        return None
    return h["reference"]["book"]

def quotes(t):
    return re.findall(r'"\s*([^"]+?)\s*"', t)

def get_items():
    out, seen = [], set()
    for book in ("bukhari", "muslim"):
        sections, hs = load(book)
        for h in hs:
            raw = clean(h["text"])
            if bare(raw).startswith(("وقال","قال","وعن","ويذكر")) or not re.search(r"(حدثنا|اخبرنا|حدثني|اخبرني)", bare(raw)[:80]):
                continue
            if book == "muslim" and "arabicnumber" not in h:
                continue
            qs = quotes(raw)
            if len(qs) != 1:
                continue
            q = qs[0].strip()
            if not (25 <= len(q) <= 380):
                continue
            # الكلام خارج الاقتباس لازم يكون راوي بس، مش سرد طويل: اتأكد إن في صيغة نقل عن النبي ﷺ
            if "صلى الله عليه وسلم" not in raw and "رسول الله" not in bare(raw) and "النبي" not in bare(raw):
                continue
            if "[" in q or "(" in q and ")" not in q:
                continue
            key = bare(q)
            if key in seen:
                continue
            ref_book = h["reference"]["book"] if book == "muslim" else None
            out.append({"book": book, "num": num_of(book, h), "text": q, "bare": key, "rbook": ref_book,
                        "raw_len": len(raw)})
            seen.add(key)
    return out

DUA_START = ("اللهم", "رب ", "يا حي", "يا مقلب")
# اختيار يدوي (رقم الحديث في الكتاب): بس أدعية عامة يقولها أي مسلم؛ مفيش أدعية خاصة بأشخاص أو معارك.
# النص نفسه بيتسحب حرفيًا من الملف؛ الأرقام دي بس هي اللي اتختارت.
DUAS = [
  ("أدعية نبوية: الاستعاذة والحماية", ["b142", "b1377", "b2822", "b2823", "b6365", "b6367", "b6369", "b6371", "b6376", "m486", "m588", "m2706", "m2716", "m2739"]),
  ("أدعية نبوية: المغفرة والرحمة", ["b5674", "b6398", "b6399", "m483", "m2697", "m709"]),
  ("أدعية نبوية: الهداية والنور وصلاح الحال", ["b6316", "m763", "m2720", "m2721", "m770"]),
  ("أدعية نبوية: الثناء والتوكل والدنيا والآخرة", ["b6389", "b6315", "m2712", "m2717", "m591", "m476", "m405"]),
  ("أدعية نبوية: الرزق والشفاء والأهل", ["b6334", "m2042", "b5742", "b6003", "b6460"]),
]
THEMES = [
  ("أحاديث الصيام ورمضان", ["b37", "b38", "b1898", "b1899", "b1901", "b1933", "b1957", "b2840", "b5927", "m1079", "m1150", "m1153", "m1155", "m1163", "m1164"]),
  ("أحاديث فضل القرآن", ["b5009", "b5027", "b5031", "b5060", "m780", "m789", "m808", "m811"]),
  ("أحاديث الصدقة والإنفاق", ["b55", "b1419", "b2320", "b5351", "m1631", "m2588"]),
  ("أحاديث بر الوالدين وصلة الرحم", ["b2067", "b5989", "b5991", "b7534", "m85", "m87", "m2555"]),
  ("أحاديث الأخلاق وحسن المعاملة", ["b10", "b5185", "b6114", "b6117", "b6951", "b5640", "b5641", "m46", "m2553", "m2568", "m2579", "m2592", "m2594"]),
  ("أحاديث الذكر والدعاء", ["b6405", "b6406", "b6473", "b7464", "m2678", "m2694", "m2726", "m2731"]),
]
BASE_ID = 9100

def pick(items, code):
    book = "bukhari" if code[0] == "b" else "muslim"
    for i in items:
        if i["book"] == book and i["num"] == code[1:]:
            return i
    raise SystemExit("not found: " + code)

def build():
    items = get_items()
    chapters = []
    for group in (DUAS, THEMES):
        for title, codes in group:
            chapters.append((title, [pick(items, c) for c in codes]))
    return chapters

def main():
    chs = build()
    out = []
    n = 0
    for k, (title, sel) in enumerate(chs):
        out.append({"id": BASE_ID + k + 1, "title": title,
                    "items": [{"text": i["text"], "count": 1, "ref": f"{NAMES[i['book']]}، حديث رقم {i['num']}"} for i in sel]})
        n += len(sel)
    data = json.dumps(out, ensure_ascii=False, indent=0, separators=(",", ":"))
    ts = ("/* مولّد بـ scripts/gen_hadith_books.py — لا تعدّله بإيد.\n"
          "   المصدر: صحيح البخاري وصحيح مسلم. كل نص قول النبي ﷺ بنصه حرفيًا من الكتاب، ومرجعه رقم الحديث. */\n"
          "import type { AdhkarChapter } from \"./adhkar-data\";\n"
          "export const HADITH_BOOK_CHAPTERS: AdhkarChapter[] = " + data + ";\n")
    dst = os.path.join(os.path.dirname(__file__), "..", "lib", "hadith-books.ts")
    open(dst, "w", encoding="utf-8").write(ts)
    print("chapters", len(out), "items", n)

if __name__ == "__main__":
    main()
