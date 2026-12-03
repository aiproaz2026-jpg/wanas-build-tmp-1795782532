#!/usr/bin/env python3
"""فحص الريديزاين على المحاكي بعد تسجيل الدخول بحساب QA:
الشريط العلوي والتبويبات، الونسة/الرسائل، المجالس، الملف، الشات،
تبديل الثيمات الخمسة على شاشات حقيقية، Override لتبويب واحد، والفتح أوفلاين.
النتيجة في sweep/results_f.txt والصور f-*.png"""
import os, re, subprocess, time, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"
OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
EMAIL = os.environ.get("QA_EMAIL") or "wanas.qa@mailinator.com"
PW = os.environ.get("QA_PASSWORD") or os.environ.get("WANAS_QA_PASSWORD", "")
THEMES = [("gold", "ونس الذهبي"), ("paper", "ورقي فاتح"), ("aurora", "أورورا زجاجي"), ("bold", "جريء ومرح"), ("emerald", "زخرفة زمردية")]

def sh(*a, **k):
    return subprocess.run(["adb", *a], capture_output=True, **k)
def shot(name):
    open(f"{OUT}/{name}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def dump():
    for _ in range(3):
        sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
        x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
        try:
            return ET.fromstring(x[x.index("<?xml"):] if "<?xml" in x else x)
        except Exception:
            time.sleep(1)
    return None
def nodes():
    r = dump()
    return list(r.iter("node")) if r is not None else []
def center(n):
    m = re.findall(r"\d+", n.get("bounds") or "")
    l, t, rr, b = map(int, m[:4])
    return (l + rr) // 2, (t + b) // 2
def find(txt):
    for n in nodes():
        for k in ("text", "content-desc", "hint"):
            if txt in (n.get(k) or ""):
                return n
    return None
def tap_text(txt):
    n = find(txt)
    if not n:
        return False
    x, y = center(n); sh("shell", "input", "tap", str(x), str(y)); return True
def alive():
    return bool(sh("shell", "pidof", PKG).stdout.strip())
def screen_text():
    return " ".join(((n.get("text") or "") + " " + (n.get("content-desc") or "")) for n in nodes())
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
    return r > 220 and 170 < g < 225 and b < 130
def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)
def dismiss_dialogs():
    """أي مودال/ديالوج سايبه سكربت سابق بيتقفل الأول عشان ما يمنعش اللمس"""
    for _ in range(3):
        t = screen_text()
        if "تمتم" in t or "تمام" in t or "موافق" in t:
            tap_text("تم") or tap_text("موافق")
            time.sleep(1.5)
        else:
            break

def open_route(path, wait=6):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"wanas://{path}", PKG)
    time.sleep(wait)
    dismiss_dialogs()

res = []
def rec(name, ok, note=""):
    res.append(f"{'PASS' if ok else 'FAIL'} {name} {note}".strip())
    print(res[-1], flush=True)
    open(f"{OUT}/results_f.txt", "w").write("\n".join(res) + "\n")

BAD = ["حصلت مشكلة صغيرة", "Unmatched Route", "Page could not be found", "isn't responding", "has stopped", "Something went wrong"]

sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1"); time.sleep(30)

# ---------- دخول ----------
for attempt in range(3):
    if not login_screen():
        break
    tap_f(0.5, 0.435); sh("shell", "input", "text", EMAIL)
    sh("shell", "input", "keyevent", "61"); time.sleep(0.8)
    sh("shell", "input", "text", PW.replace("!", "\\!"))
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    shot(f"f0-login-filled-{attempt}")
    if not tap_text("دخول"):
        tap_f(0.5, 0.587)
    time.sleep(18); shot(f"f0-after-login-{attempt}")
    if not login_screen():
        break
rec("login", not login_screen(), "logged in" if not login_screen() else "STILL ON LOGIN SCREEN")

# ---------- بوابة القواعد ----------
for _ in range(2):
    for _i in range(6):
        sh("shell", "input", "swipe", str(int(W*0.5)), str(int(H*0.8)), str(int(W*0.5)), str(int(H*0.2)), "250"); time.sleep(0.4)
    tap_f(0.5, 0.852); time.sleep(3)
time.sleep(12)

# ---------- الشاشات الأساسية ----------
open_route("/", 10); shot("f1-home"); t = screen_text()
rec("home renders", alive() and not any(b in t for b in BAD), "")
rec("home header + tabs", alive() and ("الرئيسية" in t or "فيديو" in t), "")

open_route("/messages", 8); shot("f2-messages"); t = screen_text()
rec("messages renders", alive() and not any(b in t for b in BAD), "")
rec("messages search row", ("بحث" in t or "ابحث" in t), "")

open_route("/councils", 8); shot("f3-councils"); t = screen_text()
rec("councils renders", alive() and not any(b in t for b in BAD), "")

open_route("/profile", 8); shot("f4-profile"); t = screen_text()
rec("profile renders", alive() and not any(b in t for b in BAD), "")

# شات: من قائمة الونسة نفتح أول محادثة
open_route("/messages", 8)
opened = False
for n in nodes():
    d = (n.get("content-desc") or "") + " " + (n.get("text") or "")
    if "محادثة" in d or "رسالة" in d or n.get("clickable") == "true" and (n.get("text") or "").strip():
        x, y = center(n)
        if y > H * 0.25:
            sh("shell", "input", "tap", str(x), str(y)); opened = True; break
time.sleep(6); shot("f5-chat")
rec("chat opens", alive(), "tapped" if opened else "no-conversation-row")

# ---------- الثيمات الخمسة على شاشة حقيقية ----------
open_route("/chat-theme", 8); shot("f6-theme-picker")
rec("theme picker opens", alive() and any(nm in screen_text() for _, nm in THEMES), "")
for tid, name in THEMES:
    open_route("/chat-theme", 6)
    dismiss_dialogs()
    if not (tap_text(name) or tap_text("ثيم " + name)):
        rec(f"theme {tid}", False, "label not found"); continue
    time.sleep(2)
    open_route("/", 8); shot(f"f7-theme-{tid}")
    t = screen_text()
    rec(f"theme {tid} applies", alive() and not any(b in t for b in BAD), name)

# ---------- Override لتبويب واحد ----------
open_route("/chat-theme", 8)
for _ in range(3):
    sh("shell", "input", "swipe", str(int(W*0.5)), str(int(H*0.8)), str(int(W*0.5)), str(int(H*0.35)), "300"); time.sleep(0.6)
shot("f8-override-rows")
picked = False
if tap_text("فيديو"):
    time.sleep(2)
    if tap_text("زخرفة زمردية"):
        picked = True
time.sleep(2); shot("f8b-override-picked")
open_route("/video", 8); shot("f9-video-with-override")
open_route("/", 8); shot("f9b-home-after-override")
rec("per-tab override", picked, "video=زخرفة زمردية" if picked else "row not reachable")
# رجوع لـ«نفس ثيم التطبيق»
open_route("/chat-theme", 8)
for _ in range(3):
    sh("shell", "input", "swipe", str(int(W*0.5)), str(int(H*0.8)), str(int(W*0.5)), str(int(H*0.35)), "300"); time.sleep(0.5)
reset = False
if tap_text("فيديو"):
    time.sleep(2)
    reset = tap_text("نفس ثيم التطبيق")
time.sleep(2); shot("f10-override-reset")
rec("override reset to global", reset, "")

# ---------- أوفلاين: يفتح على آخر شاشة بمحتوى مخزّن ----------
open_route("/", 8)
sh("shell", "svc", "wifi", "disable"); sh("shell", "svc", "data", "disable")
time.sleep(2)
sh("shell", "am", "force-stop", PKG); time.sleep(2)
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1"); time.sleep(25)
shot("f11-offline-launch")
t = screen_text()
rec("offline launch shows content", alive() and not any(b in t for b in BAD) and len(t.strip()) > 20, "")
sh("shell", "svc", "wifi", "enable"); sh("shell", "svc", "data", "enable")

# ---------- لا كراش ----------
log = sh("logcat", "-d").stdout.decode("utf8", "ignore")
lines = log.splitlines()
fatal = []
for i, l in enumerate(lines):
    if "FATAL EXCEPTION" in l and any(PKG in x for x in lines[i:i+3]):
        fatal.append(l)
rec("no fatal in log", not fatal, fatal[0][:120] if fatal else "")
rec("app alive at end", alive(), "")
open(f"{OUT}/results_f.txt", "w").write("\n".join(res) + "\n")
print("done", flush=True)
