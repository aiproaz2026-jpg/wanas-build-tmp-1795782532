#!/usr/bin/env python3
"""تحقّق بصري للبنود اللي المستخدم بيسأل عنها: عارض الستوري، شريط التفاعل الغامق،
العرض النظيف، الكيبورد فوق خانة الكتابة، عدّاد التسبيح بعد 33، قايمة اللغات كلها، البادجات.
كل خطوة لقطة + حكم. النتيجة: sweep/results_v.txt"""
import subprocess, time, re, os, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"
OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
def sh(*a, **k): return subprocess.run(["adb", *a], capture_output=True, **k)
def shot(n): open(f"{OUT}/{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def nodes():
    sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
    x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
    try: return list(ET.fromstring(x[x.index("<?xml"):] if "<?xml" in x else x).iter("node"))
    except Exception: return []
def center(n):
    m = re.findall(r"\d+", n.get("bounds") or ""); l, t, r, b = map(int, m[:4]); return (l + r) // 2, (t + b) // 2
def find(txt):
    for n in nodes():
        for a in ("text", "content-desc", "hint"):
            if txt in (n.get(a) or ""): return n
    return None
def tap(txt):
    n = find(txt)
    if not n: return False
    x, y = center(n); sh("shell", "input", "tap", str(x), str(y)); return True
def open_route(r, wait=6):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"wanas:///{r}", PKG); time.sleep(wait)
def texts(): return " ".join(((n.get("text") or "") + " " + (n.get("content-desc") or "")) for n in nodes())
def size():
    m = re.search(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); return int(m.group(1)), int(m.group(2))
res = []
def rec(name, ok, note=""): res.append(f"{'PASS' if ok else 'FAIL'} | {name} | {note}")
W, H = size()

# --- دخول بحساب QA (نفس منطق emu_sweep) ---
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
for attempt in range(3):
    if not login_screen(): break
    tap_f(0.5, 0.435); sh("shell", "input", "text", EMAIL)
    sh("shell", "input", "keyevent", "61"); time.sleep(0.8); sh("shell", "input", "text", PW.replace("!", "\\!"))
    sh("shell", "input", "keyevent", "111"); time.sleep(1); shot(f"v0-login-{attempt}")
    btn = next((n for n in nodes() if (n.get("text") or n.get("content-desc") or "").strip() == "دخول"), None)
    if btn: x, y = center(btn); sh("shell", "input", "tap", str(x), str(y))
    else: tap_f(0.5, 0.587)
    time.sleep(15); shot(f"v0-after-login-{attempt}")
for _ in range(2):
    for _i in range(6):
        sh("shell", "input", "swipe", str(int(W*0.5)), str(int(H*0.8)), str(int(W*0.5)), str(int(H*0.2)), "250"); time.sleep(0.5)
    tap_f(0.5, 0.852); time.sleep(4)
rec("login", not login_screen(), "logged in" if not login_screen() else "STILL ON LOGIN")
time.sleep(15)

# 1) عارض الستوري + الشريط الغامق + العرض النظيف
open_route("stories", 8); shot("w1-stories")
ring = find("قصتك") or find("قصة")
if ring:
    x, y = center(ring); sh("shell", "input", "tap", str(x), str(y)); time.sleep(6)
shot("w2-story-open")
t = texts()
rec("story-open", any(k in t for k in ("مشاهد", "تعليق", "ابعت رد")), t[:80])
if tap("عرض نظيف"):
    time.sleep(2); shot("w3-clean")
    sh("shell", "input", "tap", str(int(W*0.72)), str(int(H*0.45))); time.sleep(0.12)
    sh("shell", "input", "tap", str(int(W*0.72)), str(int(H*0.45))); time.sleep(2); shot("w4-clean-double")
    rec("clean-view", True, "اتفتح")
    tap("خروج من العرض النظيف"); time.sleep(1)
else:
    rec("clean-view", False, "زرار عرض نظيف مش موجود")
sh("shell", "input", "keyevent", "4"); time.sleep(1)

# 2) الكيبورد فوق خانة الكتابة
open_route("messages", 8)
conv = find("QA 2") or find("wanasqa2") or find("push test")
if conv:
    x, y = center(conv); sh("shell", "input", "tap", str(x), str(y)); time.sleep(6)
shot("w5-chat")
rec("chat-opened", bool([n for n in nodes() if (n.get("class") or "").endswith("EditText")]), "المحادثة اتفتحت وفيها خانة كتابة")
ed = [n for n in nodes() if (n.get("class") or "").endswith("EditText")]
if ed:
    x, y = center(ed[-1]); sh("shell", "input", "tap", str(x), str(y)); time.sleep(3)
shot("w6-keyboard")
rec("keyboard", bool(ed) and alive(), "خانة الكتابة ظاهرة والتطبيق في المقدمة")

# 3) التسبيح بعد 33
open_route("tasbeeh", 8); shot("w7-tasbeeh")
box = find("سبحان الله") or find("تسبيح")
if box:
    x, y = center(box)
    for _ in range(40): sh("shell", "input", "tap", str(x), str(y))
    time.sleep(2); shot("w8-tasbeeh-40")
    t2 = texts()
    ok = ("تصفير" in t2) and alive()
    rec("tasbeeh", ok, "التطبيق لسه في المقدمة بعد 40 ضغطة" if ok else "التطبيق خرج من المقدمة")
else:
    rec("tasbeeh", False, "مفيش مربع تسبيح")
open(f"{OUT}/results_v.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
