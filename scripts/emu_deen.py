#!/usr/bin/env python3
"""لقطات الدين: المسبحة (عدّاد لكل ذكر + تصفير + تنقل) + فهرس الأذكار + نتيجة بحث + أرقام المكتبة + الهيدر."""
import os, re, time, subprocess, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
QA_PW = os.environ.get("WANAS_QA_PASSWORD", "")
res = []


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=25)
    except Exception: return _R()


def shot(n): open(f"{OUT}/d-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def nodes():
    for _ in range(2):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK: sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(1)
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

# ===== 1) المسبحة: عدّاد لكل ذكر + تصفير + تنقل =====
go("tasbeeh", 12); time.sleep(3)
shot("01-tasbeeh")
t0 = text()
cnt = find("عدّاد ")
rec("tasbeeh-open", bool(cnt) or "تصفير" in t0, (t0[:120] if not cnt else label(cnt)[:120]).replace("\n", " "))
save()
if cnt:
    # عدّ 3 ضغطات على العدّاد
    l, t, r, b = map(int, re.findall(r"\d+", cnt.get("bounds")))
    for _k in range(3):
        sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2)); time.sleep(0.9)
    time.sleep(1.2); shot("02-tasbeeh-counted")
    c2 = find("عدّاد ")
    ok3 = bool(c2) and re.search(r"[,،]\s*3\s*من", label(c2)) is not None
    rec("tasbeeh-counter-increments", ok3, label(c2)[:120] if c2 else "no counter node")
    save()
    # تصفير
    rst = find("تصفير عدّاد")
    if rst:
        tap_node(rst); time.sleep(1.8); shot("03-tasbeeh-reset")
        c3 = find("عدّاد ")
        ok0 = bool(c3) and re.search(r"[,،]\s*0\s*من", label(c3)) is not None
        rec("tasbeeh-reset-zero", ok0, label(c3)[:120] if c3 else "no counter node")
    else:
        rec("tasbeeh-reset-zero", False, "no reset node")
    save()
    # تنقل لذكر تاني: أي chip مختلف عن الذكر الحالي
    chips = [n for n in nodes() if (n.get("text") or "").strip() and n.get("clickable") == "true"]
    cur = (c2 or cnt)
    other = None
    for n in chips:
        if other is None and (n.get("text") or "").strip() and (n.get("text") or "").strip() not in label(cur):
            other = n
    if other:
        before = label(cur)[:40]
        tap_node(other); time.sleep(2); shot("04-tasbeeh-other-dhikr")
        c4 = find("عدّاد ")
        rec("tasbeeh-switch-dhikr", bool(c4) and label(c4)[:40] != before, (label(c4)[:100] if c4 else "no counter"))
    else:
        rec("tasbeeh-switch-dhikr", False, "no other dhikr chip found")
    save()

# ===== 2) فهرس الأذكار بالأرقام =====
go("adhkar", 10); time.sleep(3); shot("05-adhkar")
t1 = text()
rec("adhkar-open", "أذكار" in t1 or "باب" in t1, t1[:140].replace("\n", " "))
save()

# ===== 3) بحث حقيقي: استغفار =====
go("adhkar?q=%D8%A7%D8%B3%D8%AA%D8%BA%D9%81%D8%A7%D8%B1", 10); time.sleep(3); shot("06-search-estaghfar")
t2 = text()
hit = "استغفار" in t2
rec("search-estaghfar-results", hit, t2[:160].replace("\n", " "))
save()

# ===== 4) بحث في تبويب رمضان/الأبواب =====
go("ramadan?q=%D8%A7%D8%B3%D8%AA%D8%BA%D9%81%D8%A7%D8%B1", 10); time.sleep(3); shot("07-search-ramadan")
t3 = text()
rec("search-ramadan-results", "استغفار" in t3, t3[:160].replace("\n", " "))
save()

# ===== 5) أرقام المكتبة على صفحة رمضان =====
go("ramadan", 10); time.sleep(3)
found = False
for _i in range(8):
    t = text()
    if "باب" in t and "ذكر" in t:
        found = True; break
    swipe_up(1)
shot("08-ramadan-counts")
rec("library-counts-visible", found, text()[:200].replace("\n", " "))
save()

# ===== 6) الهيدر من غير شريط تشخيص =====
go("", 8); time.sleep(3); shot("09-header")
th = text()
rec("header-clean", "تشخيص" not in th, th[:160].replace("\n", " "))
save()
print("\n".join(res))
