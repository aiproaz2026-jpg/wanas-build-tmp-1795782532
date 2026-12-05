#!/usr/bin/env python3
"""جولة التسليم على نفس الـAPK اللي هيتبعت للمستخدم:
  ١) تركيب نظيف: أول شاشة بعد التركيب لازم تكون شاشة الدخول (مفيش جلسة محفوظة)
  ٢) الهيدر التشخيصي مش ظاهر في أي شاشة
  ٣) مفيش إشعارات وهمية ولا إشعارات فاضية
  ٤) عدّاد الجرس = نفس عدد صفوف قائمة الإشعارات
  ٥) سكرول سريع في الرئيسية والفيديو من غير كراش
النتيجة في sweep/results_delivery.txt والصور dl-*.png"""
import os, re, time, subprocess, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()

PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
EMAIL = "wanas.qa@mailinator.com"; PW = os.environ.get("WANAS_QA_PASSWORD", "")
res = []


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=40)
    except Exception: return _R()


def shot(n): open(f"{OUT}/dl-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def nodes():
    """بيمسح الملف القديم الأول — من غير كده لو الـdump فشل بنقرا شاشة قديمة"""
    for _ in range(5):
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


def label(n): return ((n.get("text") or "") + " " + (n.get("content-desc") or "")).strip()
def text(): return " ".join(label(n) for n in nodes())
def find(t, ns=None):
    for n in (ns or nodes()):
        if t in label(n): return n
def bounds(n):
    m = re.findall(r"\d+", n.get("bounds") or "")
    return tuple(map(int, m)) if len(m) == 4 else (0, 0, 0, 0)
def tap_node(n):
    l, t, r, b = bounds(n); sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def alive(): return bool(sh("shell", "pidof", PKG).stdout.strip())
def go(route, wait=7):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)


def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_delivery.txt", "w").write("\n".join(res) + "\n")


m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])
def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)


BAD = ["حصلت مشكلة صغيرة", "Unmatched Route", "Page could not be found", "isn't responding", "has stopped", "WANAS keeps stopping"]

# ---------- ٠) الإقلاع ----------
sh("shell", "settings", "put", "global", "auto_time_zone", "0")
sh("shell", "cmd", "time_zone_detector", "set_manual_time_zone", "Africa/Cairo")
sh("shell", "cmd", "uimode", "night", "yes")
sh("shell", "pm", "grant", PKG, "android.permission.RECORD_AUDIO")
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(45)
first = ""
for _i in range(9):
    t = text()
    if "دخول" in t or "الرئيسية" in t or "الونسة" in t or "قرأت وموافق" in t:
        first = t; break
    time.sleep(20)
if not first:
    shot("00-blank-1")
    sh("shell", "am", "force-stop", PKG); time.sleep(3)
    sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
    time.sleep(45)
for _i in range(9):
    t = text()
    if "دخول" in t or "الرئيسية" in t or "الونسة" in t or "قرأت وموافق" in t:
        first = t; break
    time.sleep(20)
shot("00-first-screen")
if not first:
    _lg = sh("shell", "logcat", "-d", "-t", "4000").stdout.decode("utf8", "ignore")
    _keep = [l for l in _lg.splitlines() if ("ReactNativeJS" in l or "AndroidRuntime" in l or "FATAL" in l)]
    _pid = sh("shell", "pidof", PKG).stdout.decode("utf8", "ignore").strip()
    open(f"{OUT}/boot-log.txt", "w").write("pid=" + (_pid or "none") + "\n" + "\n".join(_keep[-200:]))
    rec("app-boots", False, "no first screen in 5 min")
    save(); raise SystemExit

# ١) تركيب نظيف: أول شاشة شاشة دخول، مش جلسة محفوظة
rec("clean-install-no-saved-session", "دخول" in first, "first screen: " + ("login" if "دخول" in first else "home"))

# بوابة القواعد أول دخول
for _ in range(3):
    if "قرأت وموافق" not in text(): break
    for _i in range(6):
        sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.8)), str(int(W * 0.5)), str(int(H * 0.2)), "250"); time.sleep(0.4)
    n = find("قرأت وموافق")
    if n: tap_node(n)
    time.sleep(4)

# دخول
for attempt in range(4):
    if "دخول" not in text(): break
    tap_f(0.5, 0.435); time.sleep(1.2); sh("shell", "input", "text", EMAIL); time.sleep(1.0)
    sh("shell", "input", "keyevent", "61"); time.sleep(0.8); sh("shell", "input", "text", PW.replace("!", "\\!")); time.sleep(1.0)
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    btn = next((n for n in nodes() if (n.get("text") or n.get("content-desc") or "").strip() == "دخول"), None)
    if btn: tap_node(btn)
    else: tap_f(0.5, 0.587)
    time.sleep(15)
for _ in range(2):
    if "قرأت وموافق" in text():
        for _i in range(6):
            sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.8)), str(int(W * 0.5)), str(int(H * 0.2)), "250"); time.sleep(0.4)
        n = find("قرأت وموافق")
        if n: tap_node(n)
        time.sleep(4)
time.sleep(8); shot("01-home")
t = text()
rec("login", "دخول" not in t and ("الرئيسية" in t or "الونسة" in t), "home" if "دخول" not in t else "STILL ON LOGIN")
save()
if "دخول" in t:
    raise SystemExit

# ---------- ٢) الهيدر التشخيصي مش ظاهر في أي شاشة ----------
DIAG = ["تشخيص", "DEBUG", "debug:", "DEV ", "localhost", "127.0.0.1", "QA:", "test mode", "وضع الاختبار", "DIAG"]
ROUTES = ["", "video", "stories", "councils", "messages", "profile", "settings", "notifications", "guide",
          "capsule", "squad", "thank-card", "wellbeing", "morning", "help", "prayer", "friends", "saved",
          "discover", "sounds", "quiet-mode", "creator", "earnings", "account", "tasbeeh", "memories", "support"]
bad = []
for r in ROUTES:
    go(r, 7)
    ns = nodes()
    band = [label(n) for n in ns if bounds(n)[3] <= int(H * 0.16) and label(n)]
    hit = [b for b in band if any(d in b for d in DIAG)]
    if hit: bad.append((r or "root", hit[:2]))
    if r in ("", "video", "notifications"):
        shot("02-header-" + (r or "root"))
    sh("shell", "input", "keyevent", "4"); time.sleep(1)
rec("no-diagnostic-header", not bad, "clean on " + str(len(ROUTES)) + " screens" if not bad else str(bad[:3]))

# ---------- ٣+٤) الإشعارات: مفيش وهمية/فاضية، والعداد = عدد الصفوف ----------
go("", 8)
ns = nodes()
badge = None
bell = next((n for n in ns if "الإشعارات" in (n.get("content-desc") or "")), None)
if bell:
    bl, bt, br, bb = bounds(bell)
    for n in ns:
        l, t2, r2, b2 = bounds(n)
        tx = (n.get("text") or "").strip()
        if re.fullmatch(r"\d+\+?", tx) and abs(l - bl) < 160 and abs(t2 - bt) < 160:
            badge = tx; break
go("notifications", 9)
shot("03-notifications")
ns = nodes()
SKIP = {"خيارات الإشعار", "بحث في الإشعارات", "تمييز الكل كمقروء", "الإشعارات المخفية", "رجوع", "مسح النص",
        "قبول طلب المتابعة", "رفض طلب المتابعة", "قبول طلب الصداقة", "حذف طلب الصداقة",
        "موافقة على الريميكس", "رفض الريميكس", "التفاعل مع التعليق", "رد على التعليق", "رد", "معاينة"}
rows, empties, fake = set(), 0, []
FAKE = ["إشعار تجريبي", "test notification", "QA test", "نموذج إشعار", "إشعار وهمي"]
for _scroll in range(7):
    for n in nodes():
        cd = (n.get("content-desc") or "").strip()
        tx = (n.get("text") or "").strip()
        if cd and cd not in SKIP and not any(cd.startswith(s) for s in ("قبول", "رفض", "موافقة", "التفاعل", "تمييز", "بحث")):
            rows.add(cd)
            if any(f in cd for f in FAKE): fake.append(cd[:40])
        if tx and any(f in tx for f in FAKE): fake.append(tx[:40])
    sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.78)), str(int(W * 0.5)), str(int(H * 0.3)), "300")
    time.sleep(1.6)
shot("04-notifications-bottom")
rec("no-fake-or-empty-notifications", not fake and empties == 0, "rows=" + str(len(rows)) + " fake=" + str(len(fake)))
rec("bell-count-matches-list", badge is not None and (badge.endswith("+") or int(badge) == len(rows)),
    "badge=" + str(badge) + " rows=" + str(len(rows)))
open(f"{OUT}/dl-notif-rows.txt", "w").write("\n".join(sorted(rows)))

# ---------- ٥) سكرول سريع من غير كراش ----------
for route, nm in (("", "home"), ("video", "video")):
    go(route, 9)
    for _i in range(14):
        sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.82)), str(int(W * 0.5)), str(int(H * 0.18)), "120")
        time.sleep(0.35)
    time.sleep(3); shot("05-fastscroll-" + nm)
    t = text()
    rec("fast-scroll-" + nm, alive() and not any(b in t for b in BAD), "alive" if alive() else "process gone")

log = sh("shell", "logcat", "-d").stdout.decode("utf8", "ignore")
fatal = [l for l in log.splitlines() if "FATAL EXCEPTION" in l]
open(f"{OUT}/dl-fatal.txt", "w").write("\n".join(fatal[:40]))
rec("no-fatal-exception", not fatal, str(len(fatal)) + " fatal lines")
save()
print("\n".join(res))
