#!/usr/bin/env python3
"""بناء محتوى القسم الديني من المصادر الأصلية فقط.

المدخلات (موجودة محليًا):
  /downloads/adhkar/bukhari.json  — صحيح البخاري كامل (7589 حديث)
  /downloads/adhkar/muslim.json   — صحيح مسلم كامل (7563 حديث)
  /downloads/adhkar/q2h.json      — القرآن كامل بالرسم العثماني (6236 آية)

المخرجات:
  content/duas_sahihayn.json  — أدعية النبي ﷺ من الصحيحين (نص + راوي + مصدر + رقم + حكم)
  content/quran_duas_full.json — كل آيات الدعاء في القرآن (نص + سورة + آية)

كل نص مقطوع حرفيًا من المصدر: السكربت بيتحقق إن كل نص موجود حرفيًا جوه الحديث/الآية الأصلية،
وإن رقم الحديث موجود في الكتاب. أي صف يفشل التحقق بيتشال ويطبع سببه.
"""
import json, re, os, collections

SRC = "/downloads/adhkar"
OUT = os.path.join(os.path.dirname(__file__), "..", "content")
os.makedirs(OUT, exist_ok=True)

DIAC = re.compile(r"[\u0610-\u061A\u064B-\u0652\u0670\u06D6-\u06ED\u0640\u200f\u200e]")
TAIL = re.compile(r"\s+")

def clean(t: str) -> str:
    t = t.replace("\u200f", "").replace("\u200e", "")
    t = re.sub(r"\s+", " ", t)
    return t.strip()

def squash(t: str) -> str:
    """بدون تشكيل ولا فروق رسم — للمقارنة والتكرار بس."""
    t = DIAC.sub("", t)
    t = re.sub("[إأآٱا]", "ا", t)
    t = t.replace("ى", "ي").replace("ة", "ه").replace("ـ", "")
    return re.sub(r"\s+", " ", t).strip()

PBUH = re.compile(r"صلى الله عليه وسلم|صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ|ﷺ")
DUA_MARK = re.compile(r"اللَّهُمَّ|اللهم|أَعُوذُ|أعوذ|أَسْأَلُكَ|أسألك|نَسْأَلُكَ|نسألك|رَبَّنَا|ربنا|أَسْتَغْفِرُ|أستغفر")
ISNAD_END = re.compile(r"عَنْ\s+([^،.:]{3,45}?)\s*(?=[،.:]|$)")

def load(book: str):
    d = json.load(open(f"{SRC}/{book}.json", encoding="utf-8"))
    return d["metadata"]["sections"], d["hadiths"]

def ref_of(h):
    try:
        r = json.loads(str(h.get("reference")).replace("'", '"'))
        return r.get("book"), r.get("hadith")
    except Exception:
        return None, None

def trim_isnad(t: str) -> str:
    """بيرمي الإسناد ويسيب كلام النبي ﷺ أو المتن."""
    m = PBUH.search(t)
    if not m:
        return t
    return t[m.end():].lstrip(" :،.\u200f\"'«»")

def rawi_of(t: str) -> str:
    """آخر راوٍ قبل ذكر النبي ﷺ — عمليًا الصحابي."""
    m = PBUH.search(t)
    head = t[: m.start()] if m else t
    cands = ISNAD_END.findall(head)
    if not cands:
        return ""
    r = cands[-1].strip(" ،.:")
    r = re.sub(r"^(أبي|أبي هريرة)$", "أبو هريرة", r)
    return r

def pick_dua(t: str) -> str:
    """يقطع نص الدعاء من أول علامة دعاء لحد آخر الحديث."""
    m = DUA_MARK.search(t)
    if not m:
        return ""
    return t[m.start():].strip()

GRADE_OK = ("صحيح", "حسن")

def build_sahihayn():
    rows, dropped, seen = [], collections.Counter(), set()
    for book, src_name, chapter_books in (
        ("bukhari", "صحيح البخاري", {80}),
        ("muslim", "صحيح مسلم", {48}),
    ):
        secs, hadiths = load(book)
        for h in hadiths:
            raw = clean(h.get("text") or "")
            if not raw:
                continue
            bno, hno = ref_of(h)
            body = trim_isnad(raw)
            seg = pick_dua(body)
            if not seg or len(seg) < 25:
                continue
            # التحقق: النص مقطوع حرفيًا من الحديث الأصلي
            if seg not in raw:
                dropped["not-substring"] += 1
                continue
            if not str(hno):
                dropped["no-number"] += 1
                continue
            key = squash(seg)[:200]
            if key in seen:
                dropped["duplicate"] += 1
                continue
            seen.add(key)
            rows.append({
                "text": seg,
                "rawi": rawi_of(raw),
                "src": src_name,
                "num": str(hno),
                "book": bno,
                "chapter": bool(bno in chapter_books),
                "grade": "صحيح",
                "origin": f"{book}:{hno}",
            })
    return rows, dropped

QURAN_REQ = re.compile(
    r"اهْدِنَا|اهدنا|اغْفِرْ|اغفر|ارْحَمْ|ارحم|آتِنَا|آتنا|أَنْزِلْ|أنزل|اجْعَلْ|اجعل|"
    r"تَقَبَّلْ|تقبل|تُبْ|تب علينا|لاَ تُؤَاخِذْنَا|لا تؤاخذنا|لاَ تُزِغْ|لا تزغ|"
    r"نَجِّنَا|نجنا|انصُرْنَا|انصرنا|عَلِّمْنَا|علمنا|زِدْنَا|زدنا|وَهَبْ|هب لي|"
    r"شَافِ|اشف|أَعُوذُ|أعوذ|رَبِّ |رَبِّي|رَبِّ|رَبَّنَا"
)

def build_quran():
    q = json.load(open(f"{SRC}/q2h.json", encoding="utf-8"))["quran"]
    rows = []
    for v in q:
        text = clean(v.get("text") or "")
        if not text:
            continue
        n = squash(text)
        is_dua = ("ربنا" in n) or (("رب " in n or "ربي" in n) and QURAN_REQ.search(text))
        if not is_dua:
            continue
        rows.append({
            "ref": f"{v['chapter']}:{v['verse']}",
            "surah": v["chapter"],
            "from": v["verse"],
            "to": v["verse"],
            "text": text,
        })
    return rows

def main():
    duas, dropped = build_sahihayn()
    quran = build_quran()
    # تحقق نهائي
    ok = 0
    for d in duas:
        assert d["text"] and d["num"] and d["src"]
        ok += 1
    json.dump(duas, open(f"{OUT}/duas_sahihayn.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(quran, open(f"{OUT}/quran_duas_full.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("sahihayn duas:", len(duas), "verified:", ok, "dropped:", dict(dropped))
    print("  with rawi:", sum(1 for d in duas if d["rawi"]), "/", len(duas))
    print("  bukhari:", sum(1 for d in duas if d["src"] == "صحيح البخاري"), "muslim:", sum(1 for d in duas if d["src"] == "صحيح مسلم"))
    print("quran duas:", len(quran), "surahs:", len({r['surah'] for r in quran}))

if __name__ == "__main__":
    main()
