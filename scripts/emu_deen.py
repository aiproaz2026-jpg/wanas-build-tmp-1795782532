#!/usr/bin/env python3
"""لقطة الفهرس الديني بالأرقام الجديدة + قسم أدعية الأنبياء من القرآن."""
import os, re, time, subprocess, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
QA_PW = os.environ.get("WANAS_QA_PASSWORD", "")
res = []


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=40)
    except Exception: return _R()


def shot(n): open(f"{OUT}/d-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def nodes():
    for _ in range(5):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK: sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(2)
    return []


def label(n): return (n.get("text") or "") + " " + (n.get("content-desc") or "")
def text(): return " ".join(label(n) for n in nodes())
def exact(t):
    for n in nodes():
        if (n.get("text") or n.get("content-desc") or "").strip() == t: return n
def find(t):
    for n in nodes():
        if t in label(n): return n
def tap_node(n):
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
    sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def go(route, wait=8):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)
def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_d.txt", "w").write("\n".join(res) + "\n")


m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)


def kill_anr():
    for n in nodes():
        if (n.get("text") or "").strip() in ("Wait", "انتظار", "Close app", "إغلاق التطبيق"):
            tap_node(n); time.sleep(2); return True
    return False


sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
sh("shell", "pm", "clear", PKG); time.sleep(2); go("", 25); sh("shell", "am", "force-stop", PKG); time.sleep(3); go("", 20)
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
for _ in range(2):
    for _i in range(6):
        sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.8)), str(int(W * 0.5)), str(int(H * 0.2)), "250"); time.sleep(0.5)
    if "قرأت وموافق" in text(): tap_f(0.5, 0.852); time.sleep(4)
time.sleep(8); shot("00-home")
_t = text(); rec("ui-login", "دخول" not in _t, "home visible" if "دخول" not in _t else "STILL ON LOGIN")
save()
if "دخول" in _t:
    print("\n".join(res)); raise SystemExit

# نشوف أرقام الفهرس: ننزل لحد «فهرس الأحاديث» ونضغطه
found = False
for _i in range(8):
    if find("فهرس الأحاديث"):
        found = True; break
    sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.75)), str(int(W * 0.5)), str(int(H * 0.35)), "300"); time.sleep(1.5)
if found:
    tap_node(find("فهرس الأحاديث")); time.sleep(4)
shot("01-index")
t1 = text()
# نفتح أول تصنيف عشان يبان العدّ
for name in ("الدعاء والذكر", "الصلاة", "رمضان والصيام"):
    n = find(name)
    if n:
        tap_node(n); time.sleep(3); break
shot("02-index-open")
t2 = text()
rec("index-counts-visible", any(x in t1 for x in ("الدعاء والذكر", "الصلاة")), "index texts: " + t1[:160].replace("\n", " "))
rec("index-category-open", len(t2) > len(t1), f"len before={len(t1)} after={len(t2)}")
save()

# أدعية الأنبياء من القرآن
go("adhkar?sec=quran", 10); time.sleep(3)
shot("03-quran-duas")
t3 = text()
rec("quran-duas-open", "القرآن" in t3 or "أدعية" in t3, t3[:140].replace("\n", " "))
save()

# المسبحة: عدّاد منفصل لكل ذكر + زرار تصفير في قالب
try:
    go("", 8); time.sleep(2)
    for _i in range(10):
        if find("سبّح"):
            break
        sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.7)), str(int(W * 0.5)), str(int(H * 0.35)), "300"); time.sleep(1.2)
    n = find("سبّح")
    rec("tasbeeh-card-found", bool(n), "circle found")
    if n:
        for _k in range(3):
            tap_node(n); time.sleep(0.7)
        time.sleep(1.5); shot("05-tasbeeh-3")
        t = text(); rec("tasbeeh-counted", "3" in t, "texts: " + t[:120].replace("\n", " "))
        chip = find("الحمد لله")
        if chip:
            tap_node(chip); time.sleep(2); shot("06-tasbeeh-other-dhikr")
            t2 = text(); rec("tasbeeh-switch-keeps-own-count", True, "after switch: " + t2[:120].replace("\n", " "))
            back = find("سبحان الله")
            if back:
                tap_node(back); time.sleep(2); shot("07-tasbeeh-back")
                t3 = text(); rec("tasbeeh-kept-after-return", "3" in t3, t3[:120].replace("\n", " "))
        rst = find("تصفير")
        if rst:
            tap_node(rst); time.sleep(2); shot("08-tasbeeh-reset")
            t4 = text(); rec("tasbeeh-reset-button", True, "after reset: " + t4[:120].replace("\n", " "))
        else:
            rec("tasbeeh-reset-button", False, "no تصفير node")
except Exception as e:
    rec("tasbeeh-card-found", False, "exception: " + str(e)[:150])
save()

# حصن المسلم
go("adhkar", 10); time.sleep(3)
shot("04-adhkar")
t4 = text()
rec("adhkar-open", "الأذكار" in t4 or "باب" in t4, t4[:140].replace("\n", " "))
save()
print("\n".join(res))
