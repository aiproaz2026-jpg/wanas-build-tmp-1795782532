#!/usr/bin/env python3
"""إثبات عدّاد التسبيح على المحاكي بلمسات حقيقية:
5 لمسات → 5، قفل/فتح الشاشة → 5، قفل التطبيق وفتحه → 5، تغيير الذكر والرجوع → 5، تصفير → 0.
وكمان مكان زر «تصفير» (جوّه الكادر تحت على اليمين). الصور sweep/tas-*.png والنتايج sweep/results_tas.txt"""
import os, re, time, subprocess, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()

PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
QA_PW = os.environ.get("WANAS_QA_PASSWORD", "")
res = []

def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/tas-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def nodes():
    for _ in range(6):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK:
                sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(2)
    return []
def label(n): return (n.get("text") or "") + " " + (n.get("content-desc") or "")
def text(): return " ".join(label(n) for n in nodes())
def find(t, ns=None):
    for n in (ns or nodes()):
        if t in label(n): return n
def bounds(n):
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds"))); return l, t, r, b
def tap_node(n):
    l, t, r, b = bounds(n); sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def tap(t, wait=1.5):
    n = find(t)
    if not n: return False
    tap_node(n); time.sleep(wait); return True
def go(route, wait=10):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG); time.sleep(wait)
def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " " + n + " " + note)

sz = sh("shell", "wm", "size").stdout.decode("utf8", "ignore")
m = re.findall(r"(\d+)x(\d+)", sz); W, H = int(m[-1][0]), int(m[-1][1])
def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)
def swipe():
    sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.75)), str(int(W * 0.5)), str(int(H * 0.25)), "300"); time.sleep(0.7)


def _edits(ns):
    out = []
    for n in ns:
        cls = n.get("class") or ""
        if "EditText" in cls:
            out.append(n)
    out.sort(key=lambda n: int(re.findall(r"\d+", n.get("bounds") or "[0,0][0,0]")[1]))
    return out

def login_ui(email, pw, tries=3):
    """دخول بالعناصر نفسها مش بالإحداثيات — يشتغل مهما كان مقاس الشاشة أو الكيبورد."""
    for _ in range(tries):
        ns = nodes()
        if not any("دخول" in label(n) for n in ns):
            return True
        es = _edits(ns)
        if len(es) < 2:
            tap_f(0.5, 0.435); time.sleep(1.5); ns = nodes(); es = _edits(ns)
        if len(es) >= 2:
            tap_node(es[0]); time.sleep(1)
            sh("shell", "input", "text", email)
            time.sleep(1)
            tap_node(es[1]); time.sleep(1)
            sh("shell", "input", "text", pw.replace("!", "\\!"))
            time.sleep(1)
            sh("shell", "input", "keyevent", "111"); time.sleep(1.2)
            btn = next((n for n in nodes() if (n.get("text") or "").strip() == "دخول"), None)
            if btn: tap_node(btn)
            else: sh("shell", "input", "keyevent", "66")
            time.sleep(14)
    return not any("دخول" in label(n) for n in nodes())

# ---------- دخول بحساب QA ----------
sh("shell", "pm", "clear", PKG); time.sleep(2)
go("", 14)
logged = login_ui("wanas.qa@mailinator.com", QA_PW)
for _ in range(2):
    for _i in range(6): swipe()
    if "قرأت وموافق" in text(): tap_f(0.5, 0.852); time.sleep(4)
time.sleep(8)
rec("ui-login", logged, "logged in" if logged else "STILL ON LOGIN")

# ---------- أدوات الشاشة ----------
def circle():
    for n in nodes():
        if "عدّاد " in (n.get("content-desc") or "") and "من" in (n.get("content-desc") or ""): return n
def value():
    n = circle()
    if not n: return None
    mm = re.search(r"(\d+)\s*من\s*(\d+)", n.get("content-desc") or "")
    return int(mm.group(1)) if mm else None
def tap_circle(k=1):
    n = circle()
    if not n: return False
    l, t, r, b = bounds(n)
    cx, cy = (l + r) // 2, (t + b) // 2
    for _ in range(k):
        sh("shell", "input", "tap", str(cx), str(cy)); time.sleep(0.45)
    time.sleep(1.5); return True

go("tasbeeh", 12); time.sleep(3)
shot("01-open")
rec("tasbeeh-screen", circle() is not None, "counter visible")

v0 = value()
tap_circle(5)
shot("02-five-taps")
v1 = value()
rec("taps-increment", v1 is not None and v1 == (v0 or 0) + 5, f"{v0} -> {v1}")

# ---------- قفل/فتح الشاشة ----------
sh("shell", "input", "keyevent", "26"); time.sleep(3)
sh("shell", "input", "keyevent", "26"); time.sleep(2)
sh("shell", "input", "keyevent", "82"); time.sleep(2)
if circle() is None: go("tasbeeh", 12)
time.sleep(2)
shot("03-after-lock")
v2 = value()
rec("survives-screen-lock", v2 == v1, f"{v1} -> {v2}")

# ---------- قفل التطبيق وفتحه ----------
sh("shell", "am", "kill", PKG); time.sleep(3)
go("tasbeeh", 14); time.sleep(3)
shot("04-after-app-kill")
v3 = value()
rec("survives-app-restart", v3 == v1, f"{v1} -> {v3}")

# ---------- تغيير الذكر والرجوع ----------
changed = tap("الْحَمْدُ لِلَّه", 2)
back = tap("سُبْحَانَ الله", 2)
time.sleep(1)
shot("05-after-dhikr-switch")
v4 = value()
rec("survives-dhikr-switch", changed and back and v4 == v1, f"switch={changed} back={back} {v1} -> {v4}")

# ---------- مكان زر التصفير ----------
rn = find("تصفير")
if rn:
    l, t, r, b = bounds(rn)
    cn = circle(); cl, ct, cr, cb = bounds(cn) if cn else (0, 0, W, H)
    inside = (l >= cl - 40 and r <= cr + 40 and t >= ct - 60 and b <= cb + 60)
    right_side = (l + r) / 2 > (cl + cr) / 2
    rec("reset-inside-card-right", inside and right_side, f"btn=({l},{t},{r},{b}) card=({cl},{ct},{cr},{cb})")
else:
    rec("reset-inside-card-right", False, "reset button not found")

# ---------- تصفير ----------
ok_reset = tap("تصفير", 2)
shot("06-after-reset")
v5 = value()
rec("reset-button-zeroes", ok_reset and v5 == 0, f"{v4} -> {v5}")

# ---------- العداد بيكمل بعد التصفير ----------
tap_circle(3)
v6 = value()
shot("07-after-reset-3-taps")
rec("counts-after-reset", v6 == 3, f"0 -> {v6}")

open(f"{OUT}/results_tas.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
