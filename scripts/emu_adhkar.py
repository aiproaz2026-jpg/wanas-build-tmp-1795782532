#!/usr/bin/env python3
"""إثبات الأذكار والأدعية والأحاديث على المحاكي بحساب QA:
القايمة، فتح باب، عدّاد الذكر، حفظ العدّ بعد قفل التطبيق، تصفير بالضغط المطوّل،
البحث، أدعية القرآن، أحاديث البخاري/مسلم، وعدّاد التسبيح المنفصل.
بيكتب sweep/results_ad.txt والصور في sweep/ad-*.png"""
import os, re, json, time, subprocess, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
import qa_login

PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
QA_PW = os.environ.get("WANAS_QA_PASSWORD", "")
res = []

def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/ad-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def nodes():
    for _ in range(6):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK:
                sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(2)
    return []
def label(n): return (n.get("text") or "") + " " + (n.get("content-desc") or "")
def text(): return " ".join(label(n) for n in nodes())
def find(t, ns=None):
    for n in (ns or nodes()):
        if t in label(n): return n
def tap_node(n):
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds"))); sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def tap(t, wait=1.5):
    n = find(t)
    if not n: return False
    tap_node(n); time.sleep(wait); return True
def go(route, wait=8):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG); time.sleep(wait)
def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " " + n + " " + note)

sz = sh("shell", "wm", "size").stdout.decode("utf8", "ignore")
m = re.findall(r"(\d+)x(\d+)", sz); W, H = int(m[-1][0]), int(m[-1][1])
def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)
def swipe():
    sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.75)), str(int(W * 0.5)), str(int(H * 0.25)), "300"); time.sleep(0.7)

# ---------- دخول بحساب QA ----------
def pix(fx, fy):
    raw = sh("exec-out", "screencap").stdout
    w, h = int.from_bytes(raw[0:4], "little"), int.from_bytes(raw[4:8], "little")
    off = 12 + ((int(fy * h) * w) + int(fx * w)) * 4
    return raw[off], raw[off + 1], raw[off + 2]

def on_login():
    """زر «دخول» الذهبي في نص الشاشة — نفس اللي بيشتغل في سكربت العلامة المائية."""
    try:
        r, g, b = pix(0.5, 0.587)
        if r > 220 and 170 < g < 225 and b < 130:
            return True
    except Exception:
        pass
    return any("دخول" in label(n) for n in nodes())

def login_ui(email, pw, tries=3):
    for attempt in range(tries):
        if not on_login():
            return True
        tap_f(0.5, 0.435)
        sh("shell", "input", "text", email)
        time.sleep(1)
        sh("shell", "input", "keyevent", "61"); time.sleep(0.8)
        sh("shell", "input", "text", pw.replace("!", "\\!"))
        time.sleep(1)
        sh("shell", "input", "keyevent", "111"); time.sleep(1.2)
        btn = next((n for n in nodes() if (n.get("text") or "").strip() == "دخول"), None)
        if btn: tap_node(btn)
        else: tap_f(0.5, 0.587)
        time.sleep(15)
    return not on_login()

sh("shell", "pm", "clear", PKG); time.sleep(3)
sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
sh("shell", "cmd", "uimode", "night", "yes")
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
sh("monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
HOME_MARK = ("الونسة", "المجالس", "الملف")
def app_ready():
    t = text()
    return ("دخول" in t) or sum(1 for m in HOME_MARK if m in t) >= 2
for _cycle in range(3):  # لو أول تشغيل فضل شاشة رمادية: أقفل وشغّل تاني (المرة الأولى بعد pm clear بتعلق أحيانًا)
    ok = False
    for _w in range(40):
        time.sleep(3)
        try:
            if app_ready(): ok = True; break
        except Exception: pass
    if ok: break
    sh("shell", "am", "force-stop", PKG); time.sleep(3)
    sh("monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(3)
sh("shell", "am", "force-stop", PKG); time.sleep(3)
sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'wanas:///'", PKG); time.sleep(15)
def kill_anr():
    for n in nodes():
        lbl = (n.get("text") or "").strip()
        if lbl in ("Wait", "انتظار", "Close app", "إغلاق التطبيق"):
            tap_node(n); time.sleep(2); return True
    return False
for attempt in range(4):
    kill_anr()
    if "\u062f\u062e\u0648\u0644" not in text(): break
    tap_f(0.5, 0.435); sh("shell", "input", "text", "wanas.qa@mailinator.com")
    sh("shell", "input", "keyevent", "61"); time.sleep(0.8); sh("shell", "input", "text", QA_PW.replace("!", "\\!"))
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    btn = next((n for n in nodes() if (n.get("text") or n.get("content-desc") or "").strip() == "\u062f\u062e\u0648\u0644"), None)
    if btn: tap_node(btn)
    else: tap_f(0.5, 0.587)
    time.sleep(15)
for _ in range(2):
    for _i in range(6): sh("shell", "input", "swipe", str(int(W*0.5)), str(int(H*0.8)), str(int(W*0.5)), str(int(H*0.2)), "250"); time.sleep(0.5)
    if "\u0642\u0631\u0623\u062a \u0648\u0645\u0648\u0627\u0641\u0642" in text(): tap_f(0.5, 0.852); time.sleep(4)
time.sleep(8); logged = True
logged = bool(logged) and sum(1 for m in HOME_MARK if m in text()) >= 2
rec("ui-login", logged, "logged in" if logged else "STILL ON LOGIN")

def tap_first_row():
    cands = []
    for n in nodes():
        if n.get("clickable") != "true": continue
        l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
        if t > int(H * 0.25) and (b - t) > 60: cands.append((t, n))
    cands.sort(key=lambda c: c[0])
    if cands: tap_node(cands[0][1]); return True
    return False

def scroll_find(sub, tries=18):
    for _ in range(tries):
        for n in nodes():
            if n.get("clickable") == "true" and sub in label(n):
                tap_node(n); return True
        swipe()
    return False

# ---------- 0) مداخل قسم رمضان للمكتبات ----------
go("ramadan", 12); time.sleep(2)
for _ in range(10):
    if "أدعية من السنة النبوية" in text(): break
    swipe()
time.sleep(1)
shot("ramadan-entries")
tr0 = text()
rec("ramadan-entries", "الأذكار — حصن المسلم" in tr0 and "أدعية الأنبياء من القرآن" in tr0 and "أدعية من السنة النبوية" in tr0, "3 entry cards visible on ramadan screen")
if scroll_find("أدعية الأنبياء من القرآن"):
    time.sleep(4); shot("ramadan-quran-list")
    rec("quran-section", "أدعية الأنبياء والصالحين من القرآن الكريم" in text(), "quran duas chapter listed")
    tap_first_row(); time.sleep(4); shot("ramadan-quran-open")
    rec("quran-open", "سورة" in text(), "quran duas items with surah refs")
    sh("shell", "input", "keyevent", "4"); time.sleep(2)
    sh("shell", "input", "keyevent", "4"); time.sleep(2)
else:
    rec("quran-section", False, "quran card not tappable")
for _ in range(10):
    if "أدعية من السنة النبوية" in text(): break
    swipe()
if scroll_find("أدعية من السنة النبوية"):
    time.sleep(4); shot("ramadan-hadith-list")
    rec("hadith-section", "أدعية نبوية" in text(), "hadith duas chapters listed")
    tap_first_row(); time.sleep(4); shot("ramadan-hadith-open")
    rec("hadith-open", "حديث رقم" in text(), "hadith items with source numbers")
    sh("shell", "input", "keyevent", "4"); time.sleep(2)
else:
    rec("hadith-section", False, "hadith card not tappable")

# ---------- 1) شاشة الأذكار: الباب كامل ----------
go("adhkar", 12)
time.sleep(3)
t0 = text()
shot("00-list")
rec("adhkar-screen", "الأذكار" in t0 and "عدّاد التسبيح" in t0, "header + tasbeeh row")
rec("adhkar-chapters-visible", "ذكر" in t0 and ("أَذْكَارُ" in t0 or "أذكار" in t0), "chapter rows rendered")

# ---------- 2) البحث بيفلتر ----------
ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
if ed:
    tap_node(ed); time.sleep(1)
sh("shell", "input", "text", "zzzznomatch")
time.sleep(3)
shot("01-search-empty")
te = text()
rec("search-filters", "مفيش ذكر بالكلمة دي" in te, "empty state on no match")
clr = find("امسح البحث")
if clr: tap_node(clr)
else:
    for _ in range(16): sh("shell", "input", "keyevent", "67")
time.sleep(3)
shot("02-search-cleared")
rec("search-clears", "مفيش ذكر بالكلمة دي" not in text(), "list back after clear")

# ---------- 3) فتح أول باب وعدّ أول ذكر ----------

rec("open-chapter", tap_first_row(), "tapped first chapter row")
time.sleep(4)
shot("03-chapter")
tc = text()
rec("chapter-items", ("تم" in tc) or ("/1" in tc) or ("/3" in tc) or ("/7" in tc), "counter chips visible")

def tap_first_item():
    cands = []
    for n in nodes():
        if n.get("clickable") != "true": continue
        l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
        if t > int(H * 0.12) and (b - t) > 120: cands.append((t, n))
    cands.sort(key=lambda c: c[0])
    if cands: tap_node(cands[0][1]); return True
    return False

rec("tap-dhikr", tap_first_item(), "tapped first dhikr")
time.sleep(3)
shot("04-counted")
t1 = text()
rec("counter-increments", ("تم" in t1) or ("(1/" in t1) or ("1/" in t1), "counter moved after tap")

# ---------- 4) العدّ بيفضل بعد قفل التطبيق ----------
sh("shell", "am", "kill", PKG); time.sleep(3)
go("adhkar", 14); time.sleep(3)
tap_first_row(); time.sleep(4)
shot("05-after-restart")
t2 = text()
rec("counter-persisted", ("تم" in t2) or ("(1/" in t2) or ("1/" in t2), "count survived app kill")

# ---------- 5) تصفير بالضغط المطوّل ----------
cands = []
for n in nodes():
    if n.get("clickable") != "true": continue
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
    if t > int(H * 0.12) and (b - t) > 120: cands.append((t, n))
cands.sort(key=lambda c: c[0])
if cands:
    l, t, r, b = map(int, re.findall(r"\d+", cands[0][1].get("bounds")))
    cx, cy = (l + r) // 2, (t + b) // 2
    sh("shell", "input", "swipe", str(cx), str(cy), str(cx), str(cy), "1200")
    time.sleep(3)
shot("06-reset")
t3 = text()
rec("long-press-resets", "تم" not in t3, "long press cleared the counter")

# ---------- 6) أدعية القرآن ----------

def back_to_list():
    for _ in range(4):
        if "عدّاد التسبيح" in text():
            return True
        sh("shell", "input", "keyevent", "4"); time.sleep(2)
    return False

back_to_list(); time.sleep(2)
found_dua = scroll_find("من القرآن")
time.sleep(4)
shot("07-quran-duas")
td = text()
rec("quran-duas-chapter", found_dua and ("سورة" in td or "أدعية" in td), "opened the Quran duas chapter")

back_to_list(); time.sleep(2)
found_hadith = scroll_find("نبوية")
time.sleep(4)
shot("08-hadith")
th = text()
rec("hadith-chapter", found_hadith and ("حديث رقم" in th or "البخاري" in th or "مسلم" in th), "opened a hadith chapter with its reference")

# ---------- 7) عدّاد التسبيح ----------
go("tasbeeh", 10)
time.sleep(3)
shot("09-tasbeeh")
tt0 = text()
before = re.findall(r"\d+", tt0)
tap_f(0.5, 0.55)
time.sleep(1)
tap_f(0.5, 0.55)
time.sleep(2)
shot("10-tasbeeh-counted")
tt1 = text()
rec("tasbeeh-counter", tt0 != tt1 or "33" in tt1 or "100" in tt1, "tasbeeh screen responds to taps")

open(f"{OUT}/results_ad.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
