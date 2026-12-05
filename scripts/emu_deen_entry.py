#!/usr/bin/env python3
"""مدخل الأذكار والرقية طول السنة: كارت في الرئيسية + بند في ☰ + شرائح الأقسام
(الكل/القرآن/السنة/الرقية/اسم الله) — وكل قسم بيفتح محتواه بمرجعه ودرجته."""
import os, re, json, time, subprocess, base64, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
QA_PW = os.environ.get("WANAS_QA_PASSWORD", "")
res = []


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a, t=25):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t)
    except Exception: return _R()


def shot(n): open(f"{OUT}/d-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def nodes(tries=3):
    for _ in range(tries):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml", t=20)
                x = sh("shell", "cat", "/sdcard/u.xml", t=15).stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK: sh("shell", "pkill", "-f", "uiautomator", t=10)
            time.sleep(1.2)
    return []


def label(n): return ((n.get("text") or "") + " " + (n.get("content-desc") or "")).strip()
def text(): return " ".join(label(n) for n in nodes())
def exact(t):
    for n in nodes():
        if (n.get("text") or n.get("content-desc") or "").strip() == t: return n
def bounds(n):
    b = re.findall(r"\d+", n.get("bounds") or "")
    return tuple(map(int, b)) if len(b) == 4 else None
def tap_node(n):
    l, t, r, b = bounds(n)
    sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def clickable(t):
    """الصف القابل للدوس اللي لابله نفس النص — أدق من exact لما العنوان والصف ليهم نفس الاسم."""
    for n in reversed(nodes()):
        if (n.get("clickable") or "") == "true" and (n.get("text") or n.get("content-desc") or "").strip() == t:
            return n


def go(route, wait=10):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)


def rec(n, ok, note=""):
    res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_deen_entry.txt", "w").write("\n".join(res) + "\n")


m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])
sdk = sh("shell", "getprop", "ro.build.version.sdk").stdout.decode().strip()
save()


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.9)


def boot_ready():
    t = text()
    return ("دخول" in t) or ("الرئيسية" in t) or ("الونسة" in t) or ("قرأت وموافق" in t)


sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(40)
_ready = False
for _i in range(8):
    if boot_ready(): _ready = True; break
    time.sleep(15)
if not _ready:
    shot("boot-blank")
    sh("shell", "am", "force-stop", PKG); time.sleep(3)
    sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
    time.sleep(45)
    for _i in range(8):
        if boot_ready(): _ready = True; break
        time.sleep(15)
rec("app-booted", _ready, "API " + sdk)
save()
for _ in range(3):
    if "دخول" not in text(): break
    tap_f(0.5, 0.435); time.sleep(1.2); sh("shell", "input", "text", "wanas.qa@mailinator.com"); time.sleep(1.2)
    sh("shell", "input", "keyevent", "61"); time.sleep(1.0); sh("shell", "input", "text", QA_PW.replace("!", "\\!")); time.sleep(1.2)
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    b = exact("دخول")
    if b: tap_node(b)
    else: tap_f(0.5, 0.587)
    time.sleep(14)
rec("ui-login", "دخول" not in text(), "API " + sdk)
save()

# ---------- 1) كارت الرئيسية ----------
go("", 10); time.sleep(4)
shot("01-home")
home = text()
card = clickable("الأذكار والرقية") or exact("الأذكار والرقية")
rec("home-card-visible", bool(card) and "الأذكار والرقية" in home, "label found" if card else "no card label on home")
if card:
    tap_node(card); time.sleep(6); shot("02-adhkar")
    t2 = text()
    opened = ("عدّاد التسبيح" in t2) or ("الفهرس" in t2) or ("ابحث في الأذكار" in t2)
    rec("home-card-opens-adhkar", opened, t2[:110])
else:
    go("adhkar", 12); time.sleep(4)
    rec("home-card-opens-adhkar", False, "card not on home — opened /adhkar directly to continue")
save()

# ---------- 2) شرائح الأقسام ----------
t3 = text()
chips = all(c in t3 for c in ["قسم الكل", "قسم القرآن", "قسم السنة", "قسم الرقية", "قسم اسم الله"])
rec("section-chips-visible", chips, "5 chips" if chips else "missing chips: " + str([c for c in ["قسم الكل", "قسم القرآن", "قسم السنة", "قسم الرقية", "قسم اسم الله"] if c not in t3]))
save()

ruq = exact("قسم الرقية")
if ruq:
    tap_node(ruq); time.sleep(5); shot("03-ruqya")
    tr = text()
    rec("ruqya-section", "الرقية الشرعية" in tr, tr[:120])
    # افتح الباب الأول وشوف المرجع (راوي/رقم/حكم أو سورة/آية)
    ch = clickable("افتح باب الرقية الشرعية")
    if ch:
        tap_node(ch); time.sleep(5); shot("04-ruqya-items")
        ti = text()
        has_ref = any(k in ti for k in ["قرآن كريم", "رواه", "متفق عليه", "سورة"])
        if not has_ref:
            # لو الدوسة ماوصلتش للباب (رجعت للرئيسية مثلا)، نرجع وندوس على الباب بمكانه
            sh("shell", "input", "keyevent", "4"); time.sleep(2)
            go("adhkar?sec=ruqya", 12); time.sleep(3)
            tap_f(0.5, 0.66); time.sleep(5); shot("04b-ruqya-items")
            ti = text()
            has_ref = any(k in ti for k in ["قرآن كريم", "رواه", "متفق عليه", "سورة"])
        rec("ruqya-content-refs", has_ref, ti[:140])
        sh("shell", "input", "keyevent", "4"); time.sleep(3)
    else:
        rec("ruqya-content-refs", False, "chapter row not found")
else:
    rec("ruqya-section", False, "no ruqya chip")
save()

if "قسم اسم الله" not in text():
    go("adhkar", 12); time.sleep(3)
ism = exact("قسم اسم الله")
if ism:
    tap_node(ism); time.sleep(5); shot("05-ism")
    tn = text()
    rec("ism-section", "أحاديث اسم الله الأعظم" in tn, tn[:120])
    ch = clickable("افتح باب أحاديث اسم الله الأعظم")
    if ch:
        tap_node(ch); time.sleep(5); shot("06-ism-items")
        ti = text()
        has_grade = any(k in ti for k in ["صحيح", "حسن", "ضعيف", "رواه"])
        if not has_grade:
            sh("shell", "input", "keyevent", "4"); time.sleep(2)
            go("adhkar?sec=ism", 12); time.sleep(3)
            tap_f(0.5, 0.66); time.sleep(5); shot("06b-ism-items")
            ti = text()
            has_grade = any(k in ti for k in ["صحيح", "حسن", "ضعيف", "رواه"])
        rec("ism-content-grade", has_grade, ti[:140])
        sh("shell", "input", "keyevent", "4"); time.sleep(3)
    else:
        rec("ism-content-grade", False, "chapter row not found")
else:
    rec("ism-section", False, "no ism chip")
save()

# ---------- 3) بند ☰ ----------
go("guide", 12); time.sleep(5)
shot("07-guide")
g = text()
row = clickable("الأذكار والرقية") or exact("الأذكار والرقية")
rec("menu-item-visible", bool(row) and "الأذكار والرقية" in g, "row in ☰" if row else "no row in ☰")
if row:
    tap_node(row); time.sleep(6); shot("08-from-menu")
    tm = text()
    rec("menu-item-opens-adhkar", ("عدّاد التسبيح" in tm) or ("ابحث في الأذكار" in tm), tm[:110])
else:
    rec("menu-item-opens-adhkar", False, "could not tap the row")
save()

pid = sh("shell", "pidof", PKG).stdout.decode().strip()
fatal = sh("shell", "logcat", "-d", "-b", "crash").stdout.decode("utf8", "ignore")
rec("no-crash", bool(pid) and "FATAL EXCEPTION" not in fatal, f"pid={bool(pid)} fatal={'FATAL EXCEPTION' in fatal}")
shot("09-final")
save()
print("\n".join(res))
