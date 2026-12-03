#!/usr/bin/env python3
"""إثبات عدّاد التسبيح على المحاكي بلمسات حقيقية + مقارنة بكسلات (مش uiautomator):
دخول بحساب الفحص (بكسل + إحداثيات زي سكربت العلامة المائية)، فتح شاشة التسبيح، لمس الدايرة،
قفل/فتح الشاشة، قفل التطبيق، وتصفير. كل خطوة بلقطة sweep/tas-*.png والنتايج sweep/results_tas.txt"""
import os, re, time, subprocess
import anr_guard; anr_guard.start()

PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
QA_EMAIL = os.environ.get("QA_EMAIL") or "wanas.qa@mailinator.com"
QA_PW = os.environ.get("QA_PASSWORD") or os.environ.get("WANAS_QA_PASSWORD", "")
res = []

def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/tas-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " " + n + " " + note); print(res[-1], flush=True)

m = re.search(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode("utf8", "ignore"))
W, H = int(m.group(1)), int(m.group(2))

def frame():
    raw = sh("exec-out", "screencap").stdout
    w = int.from_bytes(raw[0:4], "little"); h = int.from_bytes(raw[4:8], "little")
    hdr = len(raw) - w * h * 4  # 12 أو 16 حسب إصدار أندرويد
    return w, h, raw[hdr if 8 <= hdr <= 64 else 12:]

def pix(fx, fy):
    w, h, d = frame()
    off = (int(fy * h) * w + int(fx * w)) * 4
    return d[off], d[off + 1], d[off + 2]

def region(fr, x0, x1, y0, y1):
    w, h, d = fr
    rows = []
    for y in range(int(y0 * h), int(y1 * h), 4):
        rows.append(d[(y * w + int(x0 * w)) * 4:(y * w + int(x1 * w)) * 4])
    return b"".join(rows)

def diff(a, b, box=(0.25, 0.75, 0.30, 0.62)):
    ra, rb = region(a, *box), region(b, *box)
    if not ra or len(ra) != len(rb): return 1.0
    d = sum(1 for i in range(0, len(ra), 7) if abs(ra[i] - rb[i]) > 24)
    return d / max(1, len(ra) // 7)

def tap(x, y, wait=0.5):
    sh("shell", "input", "tap", str(int(x)), str(int(y))); time.sleep(wait)

def tapf(fx, fy, wait=0.5): tap(W * fx, H * fy, wait)

def on_login():
    try:
        r, g, b = pix(0.5, 0.587)
        return r > 215 and 165 < g < 230 and b < 140
    except Exception:
        return False

def login():
    for attempt in range(3):
        if not on_login():
            return True
        # إيميل
        tapf(0.5, 0.435, 0.9)
        shot(f"type-email-{attempt}-before")
        sh("shell", "input", "text", QA_EMAIL)
        time.sleep(0.6)
        shot(f"type-email-{attempt}-after")
        # باسورد: الخانة بتطلع فوق لما الكيبورد يفتح
        tapf(0.5, 0.395, 0.9)
        sh("shell", "input", "text", QA_PW)
        time.sleep(0.6)
        shot(f"type-pass-{attempt}-after")
        sh("shell", "input", "keyevent", "111")
        time.sleep(1.0)
        shot(f"after-esc-{attempt}")
        tapf(0.5, 0.587, 1.0)
        time.sleep(15)
        shot(f"after-submit-{attempt}")
        if not on_login():
            return True
    return False


def fg():
    out = sh("shell", "dumpsys", "window", "windows").stdout.decode("utf8", "ignore")
    m = re.findall(r"mCurrentFocus=.*?([A-Za-z0-9_\.]+)/", out)
    return m[-1] if m else ""

def ensure_app(tries=4):
    for i in range(tries):
        if fg().startswith(PKG) or sh("shell", "pidof", PKG).stdout.strip():
            return True
        sh("monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
        time.sleep(20)
    return False


def wait_ui(timeout=100):
    """يستنى لحد ما شاشة الدخول تبان (أو الشاشة تثبت) قبل أي كتابة."""
    last = None
    for _ in range(timeout // 4):
        if on_login():
            return "login"
        f = frame()
        if last is not None and diff(last, f, (0.1, 0.9, 0.1, 0.9)) < 0.005:
            return "stable"
        last = f
        time.sleep(4)
    return "timeout"

def onboarding():
    for _ in range(2):
        for _i in range(6):
            sh("shell", "input", "swipe", str(W // 2), str(int(H * 0.78)), str(W // 2), str(int(H * 0.22)), "250"); time.sleep(0.35)
        if on_login(): break
        tapf(0.5, 0.852, 1.5)
    time.sleep(3)

def go(route, wait=10):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG); time.sleep(wait)

sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
sh("shell", "settings", "put", "global", "anr_show_background", "0")
sh("shell", "settings", "put", "global", "window_animation_scale", "0")
sh("shell", "settings", "put", "global", "transition_animation_scale", "0")
sh("shell", "settings", "put", "global", "animator_duration_scale", "0")
sh("shell", "cmd", "uimode", "night", "yes")
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
# كيبورد إنجليزي: لو الإيميل بيتكتب بحروف لاتينية والكيبورد عربي، input text بيرمي الحروف
imes = sh("shell", "ime", "list", "-s").stdout.decode("utf8", "ignore").split()
en = next((i for i in imes if "latin" in i.lower() or "aosp" in i.lower()), None)
if en:
    sh("shell", "ime", "enable", en); time.sleep(1)
    sh("shell", "ime", "set", en); time.sleep(2)
res.append("INFO ime " + (en or "none") + " | all=" + ",".join(imes[:3]))
sh("shell", "pm", "clear", PKG); time.sleep(3)
sh("monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(32)
up = ensure_app()
res.append("INFO app-foreground " + (fg() or "unknown") + " ok=" + str(up))
st = wait_ui()
res.append("INFO ui-state " + st)
for _ in range(10):
    if on_login():
        break
    time.sleep(6)
res.append("INFO pixels login=(" + ",".join(str(c) for c in pix(0.5, 0.587)) + ") mid=(" + ",".join(str(c) for c in pix(0.5, 0.3)) + ")")

for _ in range(3):
    if anr_guard.dialog_up(): anr_guard.dismiss(); time.sleep(1.5)
logged = login()
onboarding()
rec("ui-login", logged, "logged in" if logged else "STILL ON LOGIN")
shot("00-home")

# ---------- شاشة التسبيح ----------
go("tasbeeh", 12); time.sleep(3)
for _ in range(3):
    if anr_guard.dialog_up(): anr_guard.dismiss(); time.sleep(1.5)
shot("01-screen")
f0 = frame()

# ---------- نلاقي نقطة الدايرة بالفرق البكسلي ----------
found = None
for fy in (0.42, 0.46, 0.50, 0.54, 0.38, 0.58, 0.34):
    tapf(0.5, fy, 1.2)
    f1 = frame()
    if diff(f0, f1) > 0.01:
        found = fy
        break
rec("circle-tap-point", found is not None, f"tap y={found}")

if found:
    shot("02-first-tap")
    for _ in range(4):
        tapf(0.5, found, 0.6)
    time.sleep(1.5)
    shot("03-five-taps")
    f5 = frame()
    rec("taps-change-counter", diff(f0, f5) > 0.01, f"diff={diff(f0, f5):.3f}")

    # قفل/فتح الشاشة
    sh("shell", "input", "keyevent", "26"); time.sleep(3)
    sh("shell", "input", "keyevent", "26"); time.sleep(2)
    sh("shell", "input", "keyevent", "82"); time.sleep(2)
    shot("04-after-screen-lock")
    fl = frame()
    rec("survives-screen-lock", diff(f5, fl) < 0.02, f"diff={diff(f5, fl):.3f}")

    # قفل التطبيق وفتحه
    sh("shell", "am", "kill", PKG); time.sleep(3)
    go("tasbeeh", 14); time.sleep(3)
    shot("05-after-app-kill")
    fk = frame()
    rec("survives-app-restart", diff(f5, fk) < 0.02, f"diff={diff(f5, fk):.3f}")

    # تغيير الذكر والرجوع
    tapf(0.62, 0.20, 2)
    shot("06-other-dhikr")
    tapf(0.30, 0.20, 2)
    time.sleep(1)
    shot("07-back-to-first-dhikr")
    fb = frame()
    rec("survives-dhikr-switch", diff(f5, fb) < 0.02, f"diff={diff(f5, fb):.3f}")

    # التصفير — نجرب نقط تحت يمين الكادر
    before = frame()
    hit = None
    for fx, fy in ((0.80, 0.63), (0.82, 0.60), (0.78, 0.66), (0.84, 0.57)):
        tapf(fx, fy, 1.5)
        now = frame()
        if diff(before, now) > 0.01:
            hit = (fx, fy)
            break
    shot("08-after-reset")
    rec("reset-tap", hit is not None, f"tap={hit}")

open(f"{OUT}/results_tas.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
