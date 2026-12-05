#!/usr/bin/env python3
"""لقطات محتوى الدين: صفحة رمضان (المسبحة + أرقام المكتبة + فهرس الأحاديث) + أدعية القرآن + الفهرس داخل الأذكار."""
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


def swipe_up(n=1):
    for _ in range(n):
        sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.75)), str(int(W * 0.5)), str(int(H * 0.3)), "300"); time.sleep(1.3)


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

# ===== صفحة رمضان: المسبحة =====
go("ramadan", 12); time.sleep(4)
shot("01-ramadan")
rec("ramadan-open", "رمضان" in text() or "مسبحة" in text(), text()[:120].replace("\n", " "))
save()
for _i in range(14):
    if find("سبّح"): break
    swipe_up(1)
n = find("سبّح")
rec("tasbeeh-card-found", bool(n), "circle found" if n else "not found after 14 swipes")
save()
if n:
    for _k in range(3):
        tap_node(n); time.sleep(0.8)
    time.sleep(1.5); shot("05-tasbeeh-3")
    t = text(); rec("tasbeeh-counted", "3" in t, "texts: " + t[:140].replace("\n", " "))
    save()
    chip = find("الحمد لله")
    if chip:
        tap_node(chip); time.sleep(2); shot("06-tasbeeh-other-dhikr")
        rec("tasbeeh-switch-other", True, "switched to الحمد لله")
        back = find("سبحان الله")
        if back:
            tap_node(back); time.sleep(2); shot("07-tasbeeh-back")
            t3 = text(); rec("tasbeeh-kept-after-return", "3" in t3, t3[:140].replace("\n", " "))
    else:
        rec("tasbeeh-switch-other", False, "no الحمد لله chip")
    rst = find("تصفير")
    if rst:
        tap_node(rst); time.sleep(2); shot("08-tasbeeh-reset")
        t4 = text(); rec("tasbeeh-reset-button", "3" not in t4, "after reset: " + t4[:140].replace("\n", " "))
    else:
        rec("tasbeeh-reset-button", False, "no تصفير node")
    save()

# ===== أرقام المكتبة على صفحة رمضان =====
found_counts = False
for _i in range(8):
    t = text()
    if "باب" in t and "ذكر" in t:
        found_counts = True; break
    swipe_up(1)
shot("09-counts")
t = text()
rec("library-counts-visible", found_counts, t[:200].replace("\n", " "))
save()

# ===== فهرس الأحاديث + فتح تصنيف =====
idx = None
for _i in range(8):
    idx = find("فهرس الأحاديث")
    if idx: break
    swipe_up(1)
if idx:
    tap_node(idx); time.sleep(3); shot("02-index")
    t1 = text()
    for name in ("الدعاء والذكر", "الصلاة", "رمضان والصيام"):
        c = find(name)
        if c:
            tap_node(c); time.sleep(3); break
    shot("03-index-open")
    t2 = text()
    rec("index-counts-visible", "الدعاء والذكر" in t1 or "الصلاة" in t1, t1[:180].replace("\n", " "))
    rec("index-category-open", len(t2) != len(t1), f"len before={len(t1)} after={len(t2)}")
else:
    rec("index-counts-visible", False, "فهرس الأحاديث not found")
    rec("index-category-open", False, "no index")
save()

# ===== أدعية الأنبياء من القرآن =====
go("adhkar?sec=quran", 10); time.sleep(3)
shot("04-quran-duas")
t3 = text(); rec("quran-duas-open", "القرآن" in t3 or "أدعية" in t3, t3[:140].replace("\n", " "))
save()

# ===== الأذكار: الفهرس وفيه سيد الاستغفار والحوقلة =====
go("adhkar", 10); time.sleep(3)
ib = find("فهرس الأذكار")
if ib:
    tap_node(ib); time.sleep(3); shot("10-adhkar-index")
    seen = False
    for _i in range(30):
        t = text()
        if "سيد الاستغفار" in t:
            seen = True; break
        swipe_up(1)
    shot("11-adhkar-sayyid")
    rec("sayyid-chapter-in-index", seen, "سيد الاستغفار visible in adhkar index" if seen else "not found after 30 swipes")
    hq = False
    for _i in range(20):
        t = text()
        if "الحوقلة" in t:
            hq = True; break
        swipe_up(1)
    shot("12-adhkar-hawqala")
    rec("hawqala-chapter-in-index", hq, "الحوقلة visible" if hq else "not found after 20 swipes")
else:
    rec("sayyid-chapter-in-index", False, "no فهرس button")
    rec("hawqala-chapter-in-index", False, "no فهرس button")
save()

# ===== الهيدر من غير شريط تشخيص =====
go("", 8); time.sleep(3); shot("13-header")
th = text()
rec("header-clean", "تشخيص" not in th, th[:160].replace("\n", " "))
save()
print("\n".join(res))
