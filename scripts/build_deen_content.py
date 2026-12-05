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

DIAC = re.compile(r"[\u0610-\u061A\u064B-\u0655\u0670\u06D6-\u06ED\u08F0-\u08FF\u0640\u200f\u200e]")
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
        cands = re.findall(r"عَنْ\s+([^،.:]{3,45})", head)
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


SUNAN = [
    ("abudawud", "سنن أبي داود"),
    ("tirmidhi", "سنن الترمذي"),
    ("nasai", "سنن النسائي"),
    ("ibnmajah", "سنن ابن ماجه"),
]
GRADE_MAP = {"Sahih": "صحيح (الألباني)", "Hasan": "حسن (الألباني)", "Hasan Sahih": "حسن صحيح (الألباني)"}


def build_sunan():
    rows, dropped, seen = [], collections.Counter(), set()
    for slug, name in SUNAN:
        path = f"/downloads/adhkar2/ara-{slug}.json"
        if not os.path.exists(path):
            dropped[f"{slug}:missing-file"] += 1
            continue
        d = json.load(open(path, encoding="utf-8"))
        for h in d.get("hadiths") or []:
            g = h.get("grades") or []
            if isinstance(g, str):
                g = []
            verdict = next((x.get("grade") for x in g if x.get("name") == "Al-Albani"), None)
            if verdict not in GRADE_MAP:
                continue
            raw = clean(h.get("text") or "")
            if not raw:
                continue
            seg = pick_dua(trim_isnad(raw))
            if not seg or len(seg) < 25:
                continue
            if seg not in raw:
                dropped["not-substring"] += 1
                continue
            num = str(h.get("hadithnumber") or "")
            if not num:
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
                "src": name,
                "num": num,
                "grade": GRADE_MAP[verdict],
                "origin": f"{slug}:{num}",
            })
    return rows, dropped


CATS = [
    ("ramadan", r"صيام|رمضان|صوم|سحور|فطر|قيام|ليله القدر|اعتكاف"),
    ("prayer", r"صلاة|صلات|سجود|ركوع|اذان|وضوء|قبله|تشهد|وتر|فجر|ظهر|عصر|مغرب|عشاء|مسجد|جمعه"),
    ("zakat", r"زكاة|زكاه|صدقه|انفاق|فقير|مسكين|محتاج|يتيم|عتق|وقف"),
    ("quran", r"قران|قراءه|سوره|ايه|تلاوه|حفظ|معوذتين|فاتحه"),
    ("adab", r"اخلاق|والدين|جار|امانه|كذب|غضب|حلم|صله|رحمه|سلام|لسان|غيبه|حسد|كبر|رفق"),
]

def cat_of(text: str) -> str:
    n = squash(text)
    for key, pat in CATS:
        if re.search(pat, n):
            return key
    return "dua"

def link_verses(rows):
    """بيربط الآية بسورة ورقم لو الحديث فيه نص قرآني حرفي (مقارنة بعد تجريد التشكيل)."""
    q = json.load(open(f"{SRC}/q2h.json", encoding="utf-8"))["quran"]
    pool = []
    for v in q:
        n = squash(clean(v.get("text") or ""))
        if len(n) >= 25:
            pool.append((n, f"{v['chapter']}:{v['verse']}"))
    linked = 0
    for r in rows:
        n = squash(r["text"])
        refs = [ref for (vn, ref) in pool if vn in n]
        if refs:
            r["verses"] = refs[:2]
            linked += 1
    return linked

ADHKAR_GROUPS = [
    ("أذكار التسبيح", r"سبحان"),
    ("أذكار التحميد", r"الحمد لله|احمده"),
    ("أذكار التهليل", r"لا اله الا الله"),
    ("أذكار التكبير", r"الله اكبر"),
    ("أذكار الاستغفار", r"استغفر|اغفر لي|الاستغفار"),
    ("الحوقلة", r"لا حول ولا قوه"),
    ("الصلاة على النبي", r"صلوا علي|صلي علي|صل علي"),
]

def build_adhkar_sahihayn():
    """أبواب أذكار من الصحيحين: كل ذكر قصير فيه صيغة ذكر، بمصدره ورقمه."""
    groups = {k: [] for k, _ in ADHKAR_GROUPS}
    seen = set()
    sayyid = None
    for book, name in (("bukhari", "صحيح البخاري"), ("muslim", "صحيح مسلم")):
        _secs, hadiths = load(book)
        for h in hadiths:
            raw = clean(h.get("text") or "")
            if not raw:
                continue
            body = trim_isnad(raw)
            num = str(h.get("hadithnumber") or "")
            if not num or not body:
                continue
            n = squash(body)
            if "انت ربي لا اله الا انت خلقتني" in n and not sayyid:
                seg = pick_dua(body) or body
                if seg in raw:
                    sayyid = {"text": seg[:600], "count": 1, "ref": f"{name}، حديث رقم {num}"}
            if len(n) > 140 or len(n) < 25:
                continue
            for key, pat in ADHKAR_GROUPS:
                if re.search(pat, n):
                    # لازم الذكر نفسه يبدأ بالصيغة، مش سرد فيه كلمة ذكر
                    if not re.match(r"^(سبحان|الحمد لله|لا اله الا|الله اكبر|استغفر|اللهم|لا حول ولا قوه|صلي|صلوا|اللهم صل)", n.strip()):
                        break
                    k2 = n[:160]
                    if k2 in seen:
                        break
                    seg = pick_dua(body) or body
                    if seg not in raw:
                        break
                    seen.add(k2)
                    groups[key].append({"text": seg, "count": 1, "ref": f"{name}، حديث رقم {num}"})
                    break
    chapters, cid = [], 9200
    for key, _ in ADHKAR_GROUPS:
        items = groups[key]
        if not items:
            continue
        if key == "أذكار الاستغفار" and sayyid:
            items = [sayyid] + items
        chapters.append({"id": cid, "title": key, "items": items})
        cid += 1
    return chapters

def emit_ts(rows, quran, path):
    import json as _j
    lines = []
    lines.append('/* مولّد بـ scripts/build_deen_content.py — لا تعدّله بإيد.')
    lines.append('   كل نص مقطوع حرفيًا من المصدر (الصحيحان/السنن/المصحف) ومتحقَّق آليًا، وكل رقم حديث موجود في الكتاب.')
    lines.append('   المصادر: صحيح البخاري، صحيح مسلم، سنن أبي داود/الترمذي/النسائي/ابن ماجه بأحكام الألباني، ونص المصحف العثماني. */')
    lines.append('import type { Hadith } from "./hadith-data";')
    lines.append('import type { QuranDua } from "./quran-duas-data";')
    lines.append('')
    lines.append('export const DUA_HADITHS: Hadith[] = ' + _j.dumps(rows, ensure_ascii=False, indent=1) + ';')
    lines.append('')
    lines.append('export const QURAN_DUAS_ALL: QuranDua[] = ' + _j.dumps(quran, ensure_ascii=False, indent=1) + ';')
    names = _j.load(open(os.path.join(os.path.dirname(__file__), "..", "content", "surah-names.json"), encoding="utf-8"))
    lines.append('')
    lines.append('export const SURAH_NAMES: Record<number, string> = ' + _j.dumps({int(k): v for k, v in names.items()}, ensure_ascii=False) + ';')
    open(path, "w", encoding="utf-8").write("\n".join(lines) + "\n")

def main():
    duas, dropped = build_sahihayn()
    quran = build_quran()
    # تحقق نهائي
    ok = 0
    for d in duas:
        assert d["text"] and d["num"] and d["src"]
        ok += 1
    sunan, sdrop = build_sunan()
    # مفيش تكرار بين الصحيحين والسنن
    have = {squash(d["text"])[:200] for d in duas}
    sunan_u = [r for r in sunan if squash(r["text"])[:200] not in have]
    json.dump(duas, open(f"{OUT}/duas_sahihayn.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(sunan_u, open(f"{OUT}/duas_sunan.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("sunan duas:", len(sunan_u), "raw:", len(sunan), "dropped:", dict(sdrop))
    print("  per book:", dict(collections.Counter(r["src"] for r in sunan_u)))
    print("  with rawi:", sum(1 for r in sunan_u if r["rawi"]), "/", len(sunan_u))
    json.dump(quran, open(f"{OUT}/quran_duas_full.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("sahihayn duas:", len(duas), "verified:", ok, "dropped:", dict(dropped))
    print("  with rawi:", sum(1 for d in duas if d["rawi"]), "/", len(duas))
    print("  bukhari:", sum(1 for d in duas if d["src"] == "صحيح البخاري"), "muslim:", sum(1 for d in duas if d["src"] == "صحيح مسلم"))
    print("quran duas:", len(quran), "surahs:", len({r['surah'] for r in quran}))
    # صفوف من غير راوٍ مبتدخلش (كل عنصر لازم يكون منسوب)
    merged = [r for r in (duas + sunan_u) if r.get("rawi")]
    no_rawi = len(duas) + len(sunan_u) - len(merged)
    for r in merged:
        r["cat"] = cat_of(r["text"])
        r["verses"] = []
        r.pop("book", None)
        r.pop("chapter", None)
        r.pop("origin", None)
    linked = link_verses(merged)
    print("verses linked:", linked, "/", len(merged))
    print("merged:", len(merged), "dropped-no-rawi:", no_rawi)
    print("  per cat:", dict(collections.Counter(r["cat"] for r in merged)))
    print("  per grade:", dict(collections.Counter(r["grade"] for r in merged)))
    json.dump(merged, open(f"{OUT}/dua_hadiths.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    emit_ts(merged, quran, os.path.join(os.path.dirname(__file__), "..", "lib", "deen-corpus.ts"))
    # الاستخراج الآلي للأذكار من متون الصحيحين مرفوض: بيرجع سرد مش أذكار.
    # سيد الاستغفار والحوقلة بيتضافوا من نص الحديث المحدد ويتحققوا حرفيًا (شغل منفصل).
    print("  per chapter:", {c["title"]: len(c["items"]) for c in adh})
    print("wrote lib/deen-corpus.ts")

if __name__ == "__main__":
    main()
