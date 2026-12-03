#!/usr/bin/env python3
"""إثبات قفل الونسة على المحاكي: تعيين PIN من الإعدادات، تفعيل القفل،
خروج للتطبيق والرجوع (شاشة القفل)، رمز غلط، ثم الرمز الصح.
بيكتب sweep/results_lock.txt والصور في sweep/lk-*.png"""
import os, re, time, subprocess, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()

PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
QA_PW = os.environ.get("WANAS_QA_PASSWORD", "")
PIN = "4821"
res = []

def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/lk-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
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
def bounds(n): return list(map(int, re.findall(r"\d+", n.get("bounds"))))
def tap_node(n):
    l, t, r, b = bounds(n); sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def tap(t, wait=1.5):
    n = find(t)
    if not n: return False
    tap_node(n); time.sleep(wait); return True
def go(route, wait=8):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG); time.sleep(wait)
def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " " + n + " " + note)

sz = sh("shell", "wm", "size").stdout.decode("utf8", "ignore")
m = re.findall(r"(\d+)x(\d+)", sz); W, H = int(m[-1][0]), int(m[-1][1])
def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)
def type_digits(d):
    sh("shell", "input", "text", d); time.sleep(0.8)

# ---------- دخول ----------
sh("shell", "pm", "clear", PKG); time.sleep(2)
go("", 14)
for attempt in range(3):
    if "دخول" not in text():
        break
    tap_f(0.5, 0.435); sh("shell", "input", "text", "wanas.qa@mailinator.com")
    sh("shell", "input", "keyevent", "61"); time.sleep(0.8)
    sh("shell", "input", "text", QA_PW.replace("!", "\\!"))
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    btn = next((n for n in nodes() if (n.get("text") or n.get("content-desc") or "").strip() == "دخول"), None)
    if btn: tap_node(btn)
    else: tap_f(0.5, 0.587)
    time.sleep(15)
for _ in range(2):
    for _i in range(6):
        sh("shell", "input", "swipe", str(int(W*0.5)), str(int(H*0.8)), str(int(W*0.5)), str(int(H*0.2)), "250"); time.sleep(0.5)
    if "قرأت وموافق" in text():
        tap_f(0.5, 0.852); time.sleep(4)
time.sleep(10)
rec("ui-login", "دخول" not in text(), "")

# ---------- تعيين PIN من الإعدادات ----------
go("messages", 10); time.sleep(2)
rec("open-settings", tap("الإعدادات", 2), "settings section")
shot("00-settings")
has_pin_row = find("عيّن رمز") is not None
rec("pin-row-visible", has_pin_row or find("غيّر الرمز") is not None, "PIN row present")
if find("عيّن رمز"):
    tap("عيّن رمز", 1.5)
    ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
    if ed: tap_node(ed); time.sleep(0.5)
    type_digits(PIN)
    tap("تم", 1.5)
    ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
    if ed: tap_node(ed); time.sleep(0.5)
    type_digits(PIN)
    tap("تم", 2)
shot("01-pin-set")
rec("pin-set", "مفعّل" in text(), "PIN stored (hashed in SecureStore)")

# ---------- تفعيل القفل ----------
ok_switch = tap("قفل الونسة", 2)
if not ok_switch:
    sw = next((n for n in nodes() if "Switch" in (n.get("class") or "")), None)
    if sw: tap_node(sw); time.sleep(2); ok_switch = True
shot("02-lock-on")
rec("lock-enabled", ok_switch, "tapped the lock switch")

# ---------- خروج ورجوع: شاشة القفل ----------
sh("shell", "input", "keyevent", "3"); time.sleep(4)
go("messages", 12); time.sleep(3)
shot("03-locked")
tl = text()
rec("lock-screen-on-return", "الونسة مقفولة" in tl, "lock overlay shown")
rec("lock-screen-themed", "افتح بالبصمة" in tl or "رمز PIN" in tl, "PIN path available")

# ---------- رمز غلط ----------
ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
if ed: tap_node(ed); time.sleep(0.5)
type_digits("1111")
tap("افتح بالرمز", 2)
shot("04-wrong-pin")
rec("wrong-pin-rejected", "الرمز غلط" in text() or "الونسة مقفولة" in text(), "wrong PIN stays locked")

# ---------- الرمز الصح ----------
ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
if ed: tap_node(ed); time.sleep(0.5)
type_digits(PIN)
tap("افتح بالرمز", 3)
shot("05-unlocked")
tu = text()
rec("pin-unlocks", "الونسة مقفولة" not in tu and ("الونسة" in tu or "المحادثات" in tu or "بحث" in tu), "unlocked with the right PIN")

open(f"{OUT}/results_lock.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
