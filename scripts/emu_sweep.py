#!/usr/bin/env python3
"""مرور كامل على الإيميولاتور: دخول بحساب اختبار، ثم فتح كل شاشة بالرابط العميق، لقطة + فحص عدم الانهيار. النتيجة في sweep/results.txt"""
import subprocess, time, re, os, sys, xml.etree.ElementTree as ET
PKG = "space.manus.wanas.t236350328582319"
OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
EMAIL, PW = "wanas.qa@mailinator.com", "Wanas!Qa2026"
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

sh("shell", "pm", "grant", PKG, "android.permission.RECORD_AUDIO")
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1"); time.sleep(40)
shot("00-launch"); rec("launch", alive())
# دخول
if find("البريد الإلكتروني") or find("أهلاً بيك تاني"):
    n = find("البريد الإلكتروني")
    if n:
        x, y = center(n); sh("shell", "input", "tap", str(x), str(y)); sh("shell", "input", "text", EMAIL.replace("@", "@"))
        n2 = find("كلمة المرور")
        if n2:
            x, y = center(n2); sh("shell", "input", "tap", str(x), str(y)); sh("shell", "input", "text", PW.replace("!", "\\!"))
        sh("shell", "input", "keyevent", "111")  # اخفاء الكيبورد
        time.sleep(1); shot("01-login-filled")
        tap_text("دخول"); time.sleep(12); shot("02-after-login")
        rec("login", find("أهلاً بيك تاني") is None, "")
else:
    rec("login", True, "already signed in")
home = screen_text()
rec("home-no-error", not any(b in home for b in BAD), "")
shot("03-home")
ROUTES = ["", "video", "stories", "councils", "messages", "profile", "settings", "guide", "capsule", "squad", "thank-card", "wellbeing", "morning", "help", "prayer", "notifications", "verification", "moderation", "post/new", "story/new", "friends", "saved", "medals", "visitors", "ideas", "discover", "sounds", "quiet-mode", "whatsnew", "glossary", "creator", "earnings", "safety", "account", "stamps", "stickers", "memories", "my-card", "support", "dialect", "legal", "call-settings", "two-factor", "this-route-does-not-exist"]
for r in ROUTES:
    name = r or "root"
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"wanas:///{r}", PKG); time.sleep(7)
    t = screen_text(); ok = alive() and not any(b in t for b in BAD)
    shot("r-" + name.replace("/", "_")); rec("route /" + r, ok)
    sh("shell", "input", "keyevent", "4"); time.sleep(1)
# فحص اللوج عن انهيارات
log = sh("logcat", "-d").stdout.decode("utf8", "ignore")
fatal = [l for l in log.splitlines() if "FATAL EXCEPTION" in l or "ReactNativeJS" in l and "Error" in l][:20]
open(f"{OUT}/fatal.txt", "w").write("\n".join(fatal)); open(f"{OUT}/logcat.txt", "w").write(log)
rec("no-fatal-in-log", not any("FATAL EXCEPTION" in l for l in fatal))
open(f"{OUT}/results.txt", "w").write("\n".join(res) + "\n")
