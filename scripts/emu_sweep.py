#!/usr/bin/env python3
"""مرور كامل على الإيميولاتور: دخول بحساب اختبار، ثم فتح كل شاشة بالرابط العميق، لقطة + فحص عدم الانهيار. النتيجة في sweep/results.txt"""
import subprocess, time, re, os, sys, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"
OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
import os
EMAIL, PW = "wanas.qa@mailinator.com", os.environ.get("WANAS_QA_PASSWORD", "")
def sh(*a, **k):
    return subprocess.run(["adb", *a], capture_output=True, **k)
def shot(name):
    open(f"{OUT}/{name}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def dump():
    sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
    x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
    try:
        return ET.fromstring(x[x.index("<?xml"):] if "<?xml" in x else x)
    except Exception:
        return None
def nodes():
    r = dump()
    return list(r.iter("node")) if r is not None else []
def center(n):
    m = re.findall(r"\d+", n.get("bounds"))
    l, t, rr, b = map(int, m)
    return (l + rr) // 2, (t + b) // 2
def find(txt):
    for n in nodes():
        if txt in (n.get("text") or "") or txt in (n.get("content-desc") or "") or txt in (n.get("hint") or ""):
            return n
def tap_text(txt):
    n = find(txt)
    if not n: return False
    x, y = center(n); sh("shell", "input", "tap", str(x), str(y)); return True
def alive():
    return bool(sh("shell", "pidof", PKG).stdout.strip())
def screen_text():
    return " ".join((n.get("text") or "") + " " + (n.get("content-desc") or "") for n in nodes())
BAD = ["حصلت مشكلة صغيرة", "Unmatched Route", "Page could not be found", "isn't responding", "has stopped"]
res = []
def rec(name, ok, note=""):
    res.append(f"{'PASS' if ok else 'FAIL'} {name} {note}"); print(res[-1], flush=True)

sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")  # launcher ANR dialogs on CI emulator hid the app
sh("shell", "settings", "put", "global", "auto_time_zone", "0")
sh("shell", "cmd", "time_zone_detector", "set_manual_time_zone", "Africa/Cairo")  # الجهاز الحقيقي بتوقيت القاهرة، المحاكي UTC
sh("shell", "cmd", "uimode", "night", "yes")  # الموكابات المعتمدة داكنة: المحاكي بيتشغّل ليلي (التطبيق على حسب الجهاز)
sh("shell", "pm", "grant", PKG, "android.permission.RECORD_AUDIO")
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1"); time.sleep(40)
shot("00-launch"); rec("launch", alive())
# دخول — بإحداثيات نسبية وفحص بكسل (الـuiautomator dump بيفشل لأن الشاشة فيها أنيميشن)
def wm():
    m = re.search(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode())
    return int(m.group(1)), int(m.group(2))
W, H = wm()
def pix(fx, fy):
    raw = sh("exec-out", "screencap").stdout
    w, h = int.from_bytes(raw[0:4], "little"), int.from_bytes(raw[4:8], "little")
    off = 12 + ((int(fy * h) * w) + int(fx * w)) * 4
    return raw[off], raw[off + 1], raw[off + 2]
def login_screen():
    r, g, b = pix(0.5, 0.587)
    return r > 220 and 170 < g < 225 and b < 130  # زر "دخول" الأصفر
def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)
for attempt in range(3):
    if not login_screen():
        break
    tap_f(0.5, 0.435); sh("shell", "input", "text", EMAIL)
    sh("shell", "input", "keyevent", "61"); time.sleep(0.8); sh("shell", "input", "text", PW.replace("!", "\\!"))
    sh("shell", "input", "keyevent", "111"); time.sleep(1); shot(f"01-login-filled-{attempt}")
    btn = next((n for n in nodes() if (n.get("text") or n.get("content-desc") or "").strip() == "دخول"), None)
    if btn: x, y = center(btn); sh("shell", "input", "tap", str(x), str(y))
    else: tap_f(0.5, 0.587)
    time.sleep(15); shot(f"02-after-login-{attempt}")
rec("login", not login_screen(), "logged in" if not login_screen() else "STILL ON LOGIN SCREEN")
# بوابة القواعد أول دخول: انزل لآخر الصفحة واضغط "قرأت وموافق"
for _ in range(2):
    for _i in range(6):
        sh("shell", "input", "swipe", str(int(W*0.5)), str(int(H*0.8)), str(int(W*0.5)), str(int(H*0.2)), "250"); time.sleep(0.5)
    shot("02b-rules-bottom")
    if "قرأت وموافق" in screen_text():
        pass
    tap_f(0.5, 0.852); time.sleep(4)
    shot("02c-after-rules")
time.sleep(20)
home = screen_text()
rec("home-no-error", not any(b in home for b in BAD), "")
shot("03-home")
if os.environ.get("SWEEP_LOGIN_ONLY"):
    sys.exit(0)
ROUTES = ["", "video", "stories", "councils", "messages", "profile", "settings", "guide", "capsule", "squad", "thank-card", "wellbeing", "morning", "help", "prayer", "notifications", "verification", "moderation", "post/new", "story/new", "friends", "saved", "medals", "visitors", "ideas", "discover", "sounds", "quiet-mode", "whatsnew", "glossary", "creator", "earnings", "safety", "account", "chat-theme", "tasbeeh", "stamps", "stickers", "memories", "my-card", "support", "dialect", "legal", "call-settings", "two-factor", "this-route-does-not-exist"]
for r in ROUTES:
    name = r or "root"
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"wanas:///{r}", PKG); time.sleep(7)
    t = screen_text(); ok = alive() and not login_screen() and not any(b in t for b in BAD)
    shot("r-" + name.replace("/", "_")); rec("route /" + r, ok)
    sh("shell", "input", "keyevent", "4"); time.sleep(1)
# إثبات الثيم على الجهاز: منتقي الثيم -> ثيم «ورقي فاتح» -> الرئيسية والملف بلون الثيم -> رجوع للافتراضي
sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "wanas:///chat-theme", PKG); time.sleep(6)
shot("t-00-picker")
if tap_text("ورقي فاتح"):
    time.sleep(3); shot("t-01-picker-paper")
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "wanas:///", PKG); time.sleep(7)
    shot("t-02-home-paper")
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "wanas:///profile", PKG); time.sleep(7)
    shot("t-03-profile-paper")
    rec("theme-paper-alive", alive() and not login_screen(), "")
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "wanas:///chat-theme", PKG); time.sleep(5)
    if tap_text("ونس الذهبي"):
        time.sleep(2); shot("t-04-back-to-gold")
# فحص اللوج عن انهيارات
log = sh("logcat", "-d").stdout.decode("utf8", "ignore")
fatal = [l for l in log.splitlines() if "FATAL EXCEPTION" in l or "ReactNativeJS" in l and "Error" in l][:20]
open(f"{OUT}/fatal.txt", "w").write("\n".join(fatal)); open(f"{OUT}/logcat.txt", "w").write(log)
rec("no-fatal-in-log", not any("FATAL EXCEPTION" in l for l in fatal))
open(f"{OUT}/results.txt", "w").write("\n".join(res) + "\n")
