"""تحقق مستقل: كل عنصر في lib/hadith-books.ts لازم يكون نصه جزء حرفي من الحديث ده في ملف المصدر (بعد توحيد المسافات وعلامات الاتجاه)."""
import re, json, sys, os
sys.path.insert(0, os.path.dirname(__file__))
SRC = "/downloads/adhkar/"
def n(t): return re.sub(r"\s+", " ", t.replace("\u200f", "")).strip()
ts = open(os.path.join(os.path.dirname(__file__), "..", "lib", "hadith-books.ts"), encoding="utf-8").read()
data = json.loads(ts[ts.index("= [") + 2: ts.rindex(";")])
src = {}
for b in ("bukhari", "muslim"):
    d = json.load(open(SRC + b + ".json"))["hadiths"]
    m = {}
    for h in d:
        a = h.get("arabicnumber")
        if a is None: continue
        k = str(a).split(".")[0] if b == "muslim" else str(h["hadithnumber"])
        m.setdefault(k, []).append(n(h["text"]))
    src[b] = m
bad = 0; tot = 0; seen = set()
for c in data:
    for it in c["items"]:
        tot += 1
        mm = re.match(r"(صحيح البخاري|صحيح مسلم)، حديث رقم (\d+)$", it["ref"])
        if not mm: print("BAD REF", it["ref"]); bad += 1; continue
        b = "bukhari" if "البخاري" in mm.group(1) else "muslim"
        if not any(n(it["text"]) in t for t in src[b].get(mm.group(2), [])):
            print("MISMATCH", it["ref"]); bad += 1
        if it["text"] in seen: print("DUP", it["ref"]); bad += 1
        seen.add(it["text"])
print("checked", tot, "bad", bad); sys.exit(1 if bad else 0)
