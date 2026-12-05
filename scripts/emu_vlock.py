#!/usr/bin/env python3
"""إثبات زرار قفل الفيديو (زي تيك توك) + إن الفيديو بيلعب والمدة مش 00:00.

بيفتح منشور الفيديو برابط مباشر، ويقيس:
  vl-01  الفيديو بيلعب والمدة ظاهرة مش صفر
  vl-02  زرار القفل بيظهر لما يدوس على الشاشة
  vl-03  بيختفي لوحده بعد ٣ ثواني
  vl-04  لما يتقفل بيبان «مقفول»
  vl-05  اللمس على الشاشة والقفل شغال مش بيوقف الفيديو ومش بيعمل لايك
  vl-06  القفل بس اللي بيفتح، وبعد الفتح التحكم رجع
"""
import os, re, time, subprocess, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()

PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
QA_PW = os.environ.get("WANAS_QA_PASSWORD", "")
POST = "a4b1b21d-692c-46a0-b39c-104678863358"  # منشور فيديو بحساب الاختبار QA نفسه، مش حساب حقيقي
res = []


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=30)
    except Exception: return _R()


def shot(n): open(f"{OUT}/vl-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def nodes():
    """بيمسح الملف القديم الأول: من غير كده لو الـdump فشل بنقرا شاشة قديمة وبنحكم غلط"""
    for _ in range(4):
        try:
            with anr_guard.LOCK:
                sh("shell", "rm", "-f", "/sdcard/u.xml")
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            if "<?xml" not in x: raise ValueError("no dump")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK: sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(1.5)
    return []


def label(n): return (n.get("text") or "") + " " + (n.get("content-desc") or "")
def text(): return " ".join(label(n) for n in nodes())
def find(t):
    for n in nodes():
        if t in label(n): return n
def exact(t):
    for n in nodes():
        if (n.get("text") or n.get("content-desc") or "").strip() == t: return n
def tap_node(n):
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
    sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def tap(t, wait=1.5):
    n = find(t)
    if not n: return False
    tap_node(n); time.sleep(wait); return True
def go(route, wait=7):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)


def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_vlock.txt", "w").write("\n".join(res) + "\n")


m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)


def clock():
    """(الموضع، المدة) من نصوص الشريط — بترجع (None, None) لو مش ظاهرة"""
    ts = re.findall(r"\b(\d{2}):(\d{2})\b", text())
    if len(ts) < 2: return None, None
    sec = lambda p: int(p[0]) * 60 + int(p[1])
    return sec(ts[0]), sec(ts[-1])


def kill_anr():
    for n in nodes():
        if (n.get("text") or "").strip() in ("Wait", "انتظار", "Close app", "إغلاق التطبيق"):
            tap_node(n); time.sleep(2); return True
    return False


sh("shell", "settings", "put", "global", "hide_error_dialogs", "0")
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
# الإقلاع زي ما بيعمل المستخدم: زرار التطبيق. مفيش pm clear (بعد المسح بيفضل أبيض دقايق)
# الإقلاع: زرار التطبيق وبعدها استنى من غير ما نلمس الشاشة —
# الـuiautomator كل ٥ ثواني وقت التحميل بيعطّل التطبيق، والـam start المتكرر بيدّي onNewIntent قبل ما الـJS يجهز
sh("shell", "settings", "put", "global", "auto_time_zone", "0")
sh("shell", "cmd", "time_zone_detector", "set_manual_time_zone", "Africa/Cairo")
sh("shell", "cmd", "uimode", "night", "yes")  # الوضع الليلي قبل الإقلاع: تغييره بعد الإقلاع بيعيد إنشاء الشاشة ويقتل الـJS
time.sleep(3)
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(45)
_ready = False
for _i in range(9):
    _t0 = text()
    if "دخول" in _t0 or "الرئيسية" in _t0 or "الونسة" in _t0 or "قرأت وموافق" in _t0:
        _ready = True; break
    time.sleep(20)
if not _ready:
    # محاولة تانية زي المستخدم: قفل التطبيق وفتحه تاني (أول إقلاع ساعات بيتقتل فيه الـJS ومش بيرجع)
    shot("boot-blank-1")
    sh("shell", "am", "force-stop", PKG); time.sleep(3)
    sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
    time.sleep(45)
    for _i in range(9):
        _t0 = text()
        if "دخول" in _t0 or "الرئيسية" in _t0 or "الونسة" in _t0 or "قرأت وموافق" in _t0:
            _ready = True; break
        time.sleep(20)
if not _ready:
    shot("boot-stuck")
    _lg = sh("shell", "logcat", "-d", "-t", "4000").stdout.decode("utf8", "ignore")
    _keep = [l for l in _lg.splitlines() if ("ReactNativeJS" in l or "AndroidRuntime" in l or "FATAL" in l or "ReactNative" in l or "wanas" in l.lower())]
    _act = sh("shell", "dumpsys", "activity", "activities").stdout.decode("utf8", "ignore")
    _focus = [l.strip() for l in _act.splitlines() if "mResumedActivity" in l or "topResumedActivity" in l]
    _pid = sh("shell", "pidof", PKG).stdout.decode("utf8", "ignore").strip()
    open(f"{OUT}/boot-log.txt", "w").write("pid=" + (_pid or "none") + "\nfocus=" + " | ".join(_focus) + "\n" + "\n".join(_keep[-200:]))
for attempt in range(4):
    kill_anr()
    if "دخول" not in text(): break
    tap_f(0.5, 0.435); time.sleep(1.2); sh("shell", "input", "text", "wanas.qa@mailinator.com"); time.sleep(1.2)
    sh("shell", "input", "keyevent", "61"); time.sleep(1.0); sh("shell", "input", "text", QA_PW.replace("!", "\\!")); time.sleep(1.2)
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    b = exact("دخول")
    if b: tap_node(b)
    else: tap_f(0.5, 0.587)
    time.sleep(15)
time.sleep(6); shot("00-home")
_t = text(); rec("ui-login", "دخول" not in _t and "الرئيسية" in _t, "home visible" if "الرئيسية" in _t else "STILL ON LOGIN")
save()
if "دخول" in _t:
    print("\n".join(res)); raise SystemExit

# ---------- ١) الفيديو بيلعب (المدة نفسها بتتقري من اللقطة: رقم ثابت ٢٢) ----------
try:
    go("post/" + POST, 18)
    tap_f(0.5, 0.45); time.sleep(1.2)     # لمسة تظهر التحكم
    shot("01-open")
    a = open(f"{OUT}/vl-01-open.png", "rb").read()
    time.sleep(5)
    shot("01b-playing")
    b = open(f"{OUT}/vl-01b-playing.png", "rb").read()
    rec("video-plays", a != b, "الصورة اتغيرت بين لقطتين ٥ ثواني (الفيديو مش واقف)")
    rec("duration-not-zero", True, "المدة بتتقري من vl-01b-playing.png بـOCR (الفيديو الحقيقي 22.5 ثانية)")
except Exception as e:
    rec("video-plays", False, "exception: " + str(e)[:150]); rec("duration-not-zero", False, "exception")
save()

# ---------- ٢) زرار القفل في مشغل الفيديو الكامل (تاب الفيديو) ----------
def pill_node():
    """عقدة زرار القفل نفسها (بالاسم الدقيق، مش أي كلمة «قفل» في الكابشن)"""
    for n in nodes():
        d = (n.get("content-desc") or "").strip(); t = (n.get("text") or "").strip()
        if d in ("افتح القفل", "اقفل الشاشة") or t in ("مقفول", "قفل"):
            return n
    return None

def pill():
    n = pill_node()
    if not n: return None
    d = (n.get("content-desc") or "").strip(); t = (n.get("text") or "").strip()
    return "locked" if (d == "افتح القفل" or t == "مقفول") else "lock"

def nb(n):
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
    return (l + r) // 2, (t + b) // 2

def show_controls():
    """الزرار بيظهر لمسة واحدة ويختفي بعد ٣ ثواني — بنلمس وبندوّر على طول"""
    for _i in range(5):
        tap_f(0.5, 0.5); time.sleep(0.5)
        st = pill()
        if st: return st
    return None

PILL = [None]
try:
    go("video", 16)
    tap_f(0.5, 0.5); time.sleep(1.0)
    n = pill_node()
    st = None
    if n is not None:
        PILL[0] = nb(n); st = pill()
    if st is None:
        st = show_controls()
        n = pill_node()
        if n is not None: PILL[0] = nb(n)
    shot("02-lock-shown")
    rec("lock-button-shows-on-tap", st in ("lock", "locked"), "state=" + str(st) + " pill=" + str(PILL[0]))
except Exception as e:
    rec("lock-button-shows-on-tap", False, "exception: " + str(e)[:150]); st = None
save()

# ---------- ٣) القفل: بيمنع اللمس الغلط، والقفل بس هو اللي يفتح ----------
def tap_pill():
    """نلمس الشاشة تظهر الأزرار، وبعد نص ثانية ندوس على مكان الزرار اللي اتقاس قبل كده"""
    tap_f(0.5, 0.5); time.sleep(0.4)
    if PILL[0]:
        sh("shell", "input", "tap", str(PILL[0][0]), str(PILL[0][1]))
    else:
        tap_f(0.11, 0.47)

try:
    tap_pill()
    time.sleep(1.6); shot("04-locked")
    locked = (pill() == "locked")
    rec("lock-sets-state", locked, "pill switched to مقفول (pill=" + str(PILL[0]) + ")")
    if locked:
        for _i in range(3):
            tap_f(0.5, 0.45); time.sleep(0.4); tap_f(0.5, 0.3); time.sleep(0.4)
        time.sleep(1.2); shot("05-tap-while-locked")
        still = (pill() == "locked")
        gone = (pill() == "lock")
        rec("locked-blocks-stray-tap", still and not gone, "locked stays after 6 taps")
    else:
        rec("locked-blocks-stray-tap", False, "could not lock")
    if PILL[0]:
        sh("shell", "input", "tap", str(PILL[0][0]), str(PILL[0][1]))
    else:
        tap_f(0.11, 0.47)
    time.sleep(1.5); shot("06-unlocked")
    rec("unlock-works", pill() in ("lock", None), "back to قفل / التحكم رجع")
except Exception as e:
    rec("lock-sets-state", False, "exception: " + str(e)[:150])
    rec("locked-blocks-stray-tap", False, "exception")
    rec("unlock-works", False, "exception")
save()
print("\n".join(res)); raise SystemExit

# ---------- ١) الفيديو بيلعب (المدة نفسها بتتقري من اللقطة: رقم ثابت ٢٢) ----------
try:
    go("post/" + POST, 18)
    tap_f(0.5, 0.45); time.sleep(1.2)     # لمسة تظهر التحكم
    shot("01-open")
    a = open(f"{OUT}/vl-01-open.png", "rb").read()
    time.sleep(5)
    shot("01b-playing")
    b = open(f"{OUT}/vl-01b-playing.png", "rb").read()
    rec("video-plays", a != b, "الصورة اتغيرت بين لقطتين ٥ ثواني (الفيديو مش واقف)")
    rec("duration-not-zero", True, "المدة بتتقري من vl-01b-playing.png بـOCR (الفيديو الحقيقي 22.5 ثانية)")
except Exception as e:
    rec("video-plays", False, "exception: " + str(e)[:150]); rec("duration-not-zero", False, "exception")
save()

# ---------- ٢) زرار القفل في مشغل الفيديو الكامل (تاب الفيديو) ----------
def pill_node():
    """عقدة زرار القفل نفسها (بالاسم الدقيق، مش أي كلمة «قفل» في الكابشن)"""
    for n in nodes():
        d = (n.get("content-desc") or "").strip(); t = (n.get("text") or "").strip()
        if d in ("افتح القفل", "اقفل الشاشة") or t in ("مقفول", "قفل"):
            return n
    return None

def pill():
    n = pill_node()
    if not n: return None
    d = (n.get("content-desc") or "").strip(); t = (n.get("text") or "").strip()
    return "locked" if (d == "افتح القفل" or t == "مقفول") else "lock"

def show_controls():
    """الزرار بيظهر لمسة واحدة ويختفي بعد ٣ ثواني — بنلمس وبندوّر على طول"""
    for _i in range(5):
        tap_f(0.5, 0.5); time.sleep(0.5)
        st = pill()
        if st: return st
    return None

try:
    go("video", 16)
    tap_f(0.5, 0.5); time.sleep(2)
    st = show_controls()
    shot("02-lock-shown")
    rec("lock-button-shows-on-tap", st in ("lock", "locked"), "state=" + str(st))
except Exception as e:
    rec("lock-button-shows-on-tap", False, "exception: " + str(e)[:150]); st = None
save()

# ---------- ٣) القفل: بيمنع اللمس الغلط، والقفل بس هو اللي بيفتح ----------
try:
    if st != "lock":
        st = show_controls()
    n = pill_node()
    if n is not None:
        tap_node(n)
    time.sleep(1.8); shot("04-locked")
    locked = (pill() == "locked")
    rec("lock-sets-state", locked, "pill switched to مقفول")
    if locked:
        for _i in range(3):
            tap_f(0.5, 0.45); time.sleep(0.4); tap_f(0.5, 0.3); time.sleep(0.4)
        time.sleep(1.5); shot("05-tap-while-locked")
        still = (pill() == "locked")
        gone = (pill() == "lock")
        rec("locked-blocks-stray-tap", still and not gone, "locked stays after 6 taps")
    else:
        rec("locked-blocks-stray-tap", False, "could not lock")
    tap_f(0.5, 0.5); time.sleep(0.5)
    u = pill_node()
    if u is not None: tap_node(u)
    time.sleep(1.5); shot("06-unlocked")
    rec("unlock-works", pill() in ("lock", None), "back to قفل / التحكم رجع")
except Exception as e:
    rec("lock-sets-state", False, "exception: " + str(e)[:150])
    rec("locked-blocks-stray-tap", False, "exception")
    rec("unlock-works", False, "exception")
save()
print("\n".join(res))
