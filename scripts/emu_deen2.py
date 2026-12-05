#!/usr/bin/env python3
"""الشاشتين الجداد: الرقية الشرعية + أحاديث اسم الله الأعظم.
بيتأكد إن الكارتين ظاهرين على الرئيسية، والشاشتين بيفتحوا بمحتواهم من غير كراش (pid شغال + مفيش FATAL في اللوج)."""
import os, re, time, subprocess, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
QA_PW = os.environ.get("WANAS_QA_PASSWORD", "")
res = []


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a, t=25):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t)
    except Exception: return _R()


def shot(n): open(f"{OUT}/n-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def nodes():
    for _ in range(2):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml", t=20)
                x = sh("shell", "cat", "/sdcard/u.xml", t=15).stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK: sh("shell", "pkill", "-f", "uiautomator", t=10)
            time.sleep(1.2)
    return []


def label(n): return (n.get("text") or "") + " " + (n.get("content-desc") or "")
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
def go(route, wait=10):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)


def rec(n, ok, note=""):
    res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_deen2.txt", "w").write("\n".join(res) + "\n")


m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])
sdk = sh("shell", "getprop", "ro.build.version.sdk").stdout.decode().strip()


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.9)


def alive(): return bool(sh("shell", "pidof", PKG).stdout.decode().strip())
def fatal():
    o = sh("shell", "logcat", "-d", "-b", "crash", t=40).stdout.decode("utf8", "ignore")
    return PKG in o and ("FATAL" in o or "AndroidRuntime" in o)


sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
go("", 15); time.sleep(3)
if "دخول" in text():
    for _ in range(3):
        tap_f(0.5, 0.435); time.sleep(1.2); sh("shell", "input", "text", "wanas.qa@mailinator.com"); time.sleep(1.2)
        sh("shell", "input", "keyevent", "61"); time.sleep(1.0); sh("shell", "input", "text", QA_PW.replace("!", "\\!")); time.sleep(1.2)
        sh("shell", "input", "keyevent", "111"); time.sleep(1)
        b = exact("دخول")
        if b: tap_node(b)
        else: tap_f(0.5, 0.587)
        time.sleep(14)
        if "دخول" not in text(): break
rec("logged-in", "دخول" not in text(), "API " + sdk)
save()

# الكارتين على الرئيسية
go("ramadan", 14); time.sleep(4); shot("01-home")
for _ in range(6):
    sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.75)), str(int(W * 0.5)), str(int(H * 0.35)), "300"); time.sleep(0.6)
    t = text()
    if "الرقية الشرعية" in t and "أحاديث اسم الله الأعظم" in t: break
shot("02-home-cards")
t = text()
rec("home-card-ruqya", "الرقية الشرعية" in t, "visible on home")
rec("home-card-ism", "أحاديث اسم الله الأعظم" in t, "visible on home")
save()

# شاشة الرقية
go("ruqya", 12); time.sleep(3); shot("03-ruqya")
t = text()
rec("ruqya-opens", "الرقية الشرعية" in t, t[:120].replace("\n", " "))
_ch = exact("الرقية الشرعية")
if _ch is not None: tap_node(_ch); time.sleep(3); shot("03b-ruqya-items"); t = text()
rec("ruqya-content", ("الفاتحة" in t) or ("آية الكرسي" in t) or ("قرآن كريم" in t) or ("صحيح" in t), "isnad/ref text present")
save()

# شاشة اسم الله الأعظم
go("ism", 12); time.sleep(3); shot("04-ism")
t = text()
rec("ism-opens", "أحاديث اسم الله الأعظم" in t, t[:120].replace("\n", " "))
_ch = exact("أحاديث اسم الله الأعظم")
if _ch is not None: tap_node(_ch); time.sleep(3); shot("04b-ism-items"); t = text()
rec("ism-content", ("الصمد" in t) or ("صحيح" in t) or ("حسن" in t) or ("بريدة" in t), "hadith text/grade present")
save()

# البحث في الشاشة (نفس شاشة الأذكار)
try:
    sb = exact("ابحث في الأذكار") or next((n for n in nodes() if "بحث" in label(n)), None)
    if sb is not None:
        tap_node(sb); time.sleep(2); sh("shell", "input", "text", "الصمد"); time.sleep(3); shot("05-ism-search")
        rec("ism-search", "الصمد" in text(), "typed in search")
    else:
        rec("ism-search", False, "search field not found")
except Exception as e:
    rec("ism-search", False, "exception: " + str(e)[:120])
save()

rec("no-crash", alive() and not fatal(), f"pid={alive()} fatal={fatal()}")
shot("06-final")
save()
print("\n".join(res))
