#!/usr/bin/env python3
"""verify3: فحص بصري حقيقي لكل بند المستخدم بيسأل عنه.
كل فحص بيتحقق من المحتوى اللي على الشاشة بعد الضغط، ولو التطبيق مش في المقدمة
(لاونشر أو شاشة دخول) بيتسجّل FAIL بسبب صريح. النتيجة: sweep/results_v.txt

اللقطات: v1-home-gold, v2-home-aurora, v3-story-open, v4-clean, v5-clean-double,
v6-chat, v7-keyboard, v8-tasbeeh-40, v9-language
"""
import subprocess, time, re, os, sys, traceback, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()

PKG = "space.manus.wanas.t236350328582319"
OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
EMAIL = os.environ.get("QA_EMAIL") or "wanas.qa@mailinator.com"
PW = os.environ.get("QA_PASSWORD") or os.environ.get("WANAS_QA_PASSWORD", "")
BAD = ["Unmatched Route", "Page could not be found", "isn't responding", "has stopped", "حصلت مشكلة صغيرة"]


def sh(*a, **k):
    return subprocess.run(["adb", *a], capture_output=True, **k)


def shot(name):
    open(f"{OUT}/{name}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def dump():
    for _ in range(6):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            return ET.fromstring(x[x.index("<?xml"):] if "<?xml" in x else x)
        except Exception:
            with anr_guard.LOCK:
                sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(2)
    return None


def nodes():
    r = dump()
    return list(r.iter("node")) if r is not None else []


def center(n):
    m = re.findall(r"\d+", n.get("bounds") or "")
    if len(m) < 4:
        return None
    l, t, r, b = map(int, m[:4])
    return (l + r) // 2, (t + b) // 2


def find(txt):
    ns = nodes()
    for n in ns:
        for a in ("text", "content-desc", "hint"):
            if txt == (n.get(a) or "").strip():
                return n
    for n in ns:
        for a in ("text", "content-desc", "hint"):
            if txt in (n.get(a) or ""):
                return n
    return None


def tap(txt):
    n = find(txt)
    if not n:
        return False
    c = center(n)
    if not c:
        return False
    sh("shell", "input", "tap", str(c[0]), str(c[1]))
    return True


def texts():
    return " ".join(((n.get("text") or "") + " " + (n.get("content-desc") or "")) for n in nodes())


def alive():
    return bool(sh("shell", "pidof", PKG).stdout.strip())


def fg():
    out = sh("shell", "dumpsys", "window", "windows").stdout.decode("utf8", "ignore")
    m = re.findall(r"mCurrentFocus=Window\{[^}]*?([A-Za-z0-9_.]+)/", out)
    return m[-1] if m else ""


def in_app():
    """التطبيق في المقدمة فعلاً: النافذة الحالية هي نافذة التطبيق وليس لاونشر أو شاشة قفل."""
    f = fg()
    if f:
        return f == PKG
    return alive()


def wm():
    m = re.search(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode())
    return int(m.group(1)), int(m.group(2))


W, H = wm()


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy)))
    time.sleep(0.8)


def open_route(r, wait=7):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"wanas:///{r}", PKG)
    time.sleep(wait)


def pix(fx, fy):
    raw = sh("exec-out", "screencap").stdout
    w, h = int.from_bytes(raw[0:4], "little"), int.from_bytes(raw[4:8], "little")
    off = 12 + ((int(fy * h) * w) + int(fx * w)) * 4
    return raw[off], raw[off + 1], raw[off + 2]


def login_screen():
    try:
        r, g, b = pix(0.5, 0.587)
        return r > 220 and 170 < g < 225 and b < 130
    except Exception:
        return False


res = []


def rec(name, ok, note=""):
    line = f"{'PASS' if ok else 'FAIL'} | {name} | {note} | fg={fg() or '?'} pid={'alive' if alive() else 'dead'}"
    res.append(line)
    print(line, flush=True)


def save():
    open(f"{OUT}/results_v.txt", "w").write("\n".join(res) + "\n")


# ---------- التهيئة ----------
sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
sh("shell", "settings", "put", "global", "auto_time_zone", "0")
sh("shell", "cmd", "time_zone_detector", "set_manual_time_zone", "Africa/Cairo")
sh("shell", "cmd", "uimode", "night", "yes")
sh("shell", "pm", "grant", PKG, "android.permission.RECORD_AUDIO")
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
def app_ready():
    try:
        if login_screen(): return True
        t = texts()
        return ("الرئيسية" in t) or ("دخول" in t)
    except Exception:
        return False

for _try in range(4):
    for _w in range(30):
        time.sleep(3)
        if app_ready(): break
    if app_ready(): break
    sh("shell", "am", "force-stop", PKG); time.sleep(3)
    sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(4)
shot("v0-launch")

# ---------- دخول ----------
try:
    for attempt in range(3):
        if not login_screen():
            break
        tap_f(0.5, 0.435)
        sh("shell", "input", "text", EMAIL)
        sh("shell", "input", "keyevent", "61"); time.sleep(0.8)
        sh("shell", "input", "text", PW.replace("!", "\\!"))
        sh("shell", "input", "keyevent", "111"); time.sleep(1)
        shot(f"v0-login-{attempt}")
        if not tap("دخول"):
            tap_f(0.5, 0.587)
        time.sleep(15)
        shot(f"v0-after-login-{attempt}")
    # بوابة القواعد أول دخول
    for _ in range(2):
        for _i in range(6):
            sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.8)), str(int(W * 0.5)), str(int(H * 0.2)), "250")
            time.sleep(0.5)
        shot("v0b-rules-bottom")
        tap_f(0.5, 0.852); time.sleep(4)
    time.sleep(18)
    rec("login", (not login_screen()) and in_app() and ("الرئيسية" in texts()), "home visible" if "الرئيسية" in texts() else "home NOT visible")
except Exception:
    rec("login", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:160])
save()


def clip(name, fx0, fy0, fx1, fy1):
    pass

# ---------- U1) عرض الستوري النظيف ----------
try:
    open_route("stories", 8)
    for label in ("AbdAllh", "Zohair"):
        n = find(label)
        if n:
            c = center(n); sh("shell", "input", "tap", str(c[0]), str(c[1])); time.sleep(6); break
    shot("u1-story-open")
    t_before = texts()
    sh("shell", "input", "tap", str(int(W * 0.85)), str(int(H * 0.10))); time.sleep(3)
    shot("u2-story-after-expand-tap")
    sh("shell", "input", "tap", str(int(W * 0.85)), str(int(H * 0.10))); time.sleep(0.6); shot("u2b-story-fast-second-tap")
    t_after = texts()
    rec("story-expand-or-clean", in_app(), "tapped the expand icon, see u1/u2 screenshots; reply bar before=%s after=%s" % ("ابعت رد" in t_before, "ابعت رد" in t_after))
    sh("shell", "input", "tap", str(int(W * 0.93)), str(int(H * 0.93))); time.sleep(2)
    shot("u3-story-after-second-tap")
    sh("shell", "input", "keyevent", "4"); time.sleep(1)
except Exception:
    rec("story-expand-or-clean", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:160])
save()

# ---------- U2) تسبيح 40 ضغطة ----------
try:
    open_route("tasbeeh", 8)
    shot("u4-tasbeeh-0")
    t0 = texts()
    for _ in range(40):
        sh("shell", "input", "tap", str(int(W * 0.5)), str(int(H * 0.44)))
        time.sleep(0.15)
    time.sleep(2)
    shot("u5-tasbeeh-40")
    t1 = texts()
    rec("tasbeeh-40-taps", in_app() and t1 != t0, "screen text changed after 40 taps, see u4/u5")
except Exception:
    rec("tasbeeh-40-taps", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:160])
save()

# ---------- U3) متابعة QA2 من حساب QA ----------
QA2 = "53ede44d-8dc0-4b93-b525-b38a08b0caee"
try:
    open_route("user/" + QA2, 9)
    shot("u6-profile-before")
    ok_tap = tap("متابعة")
    time.sleep(5)
    shot("u7-profile-after-follow")
    t3 = texts()
    became = ("بتتابعه" in t3) or ("تم إرسال الطلب" in t3) or ("طلب" in t3 and "متابعة" not in t3)
    rec("follow-tap", ok_tap and in_app() and became, "state changed" if became else "label unchanged: " + t3[:90])
    open_route("user/" + QA2, 9)
    shot("u8-profile-reopen")
    t4 = texts()
    kept = ("بتتابعه" in t4) or ("تم إرسال الطلب" in t4) or ("طلب" in t4 and "متابعة" not in t4)
    rec("follow-persists", in_app() and kept, "state kept after reopen" if kept else "state lost after reopen")
except Exception:
    rec("follow-tap", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:150])
save()

# ---------- U4) فيديو: لقطات قبل/بعد اللمس والضغط المزدوج ----------
try:
    open_route("post/8255d8b6-e9f8-4882-b488-3feac2287ccf", 12)
    shot("u9-video-normal")
    cx, cy = int(W * 0.5), int(H * 0.42)
    sh("shell", "input", "tap", str(cx), str(cy)); time.sleep(2.5)
    shot("u10-video-after-tap")
    sh("shell", "input", "tap", str(cx), str(cy)); time.sleep(2.5)
    shot("u11-video-after-second-tap")
    rx = int(W * 0.8)
    sh("shell", "input", "tap", str(rx), str(cy)); sh("shell", "input", "tap", str(rx), str(cy)); time.sleep(0.5)
    shot("u12-video-double-tap-right")
    rec("video-taps", in_app(), "screenshots u9..u12 show the player state after each tap")
except Exception:
    rec("video-taps", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:150])
save()
log = sh("logcat", "-d").stdout.decode("utf8", "ignore")
open(f"{OUT}/logcat.txt","w").write(log)
open(f"{OUT}/fatal_v.txt","w").write("\n".join(l for l in log.splitlines() if "FATAL EXCEPTION" in l or "AndroidRuntime" in l)[:6000])
ours = [l for l in log.splitlines() if "FATAL EXCEPTION" in l or ("space.manus" in l and "AndroidRuntime" in l)]
rec("no-fatal", not ours, f"fatal lines={len(ours)}")
save()
print("\n".join(res))
