#!/usr/bin/env python3
"""إثبات الكيبورد: الكومبوزر لازم يبقى فوق الكيبورد بالظبط، والقائمة تتقلّ وتتزحلق لآخر رسالة.

بيقرا ارتفاع الكيبورد من لوج التطبيق نفسه ([wanas.kb] ime=<dp>) ويقارنه بحدود مربع الكتابة
من uiautomator. PASS يعني مربع الكتابة ظاهر فوق الكيبورد فعلًا في اللقطة.
"""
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


def shot(n): open(f"{OUT}/k-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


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
def save(): open(f"{OUT}/results_k.txt", "w").write("\n".join(res) + "\n")


def kb_dp():
    out = sh("shell", "logcat", "-d", "-s", "ReactNativeJS:*").stdout.decode("utf8", "ignore")
    hits = re.findall(r"\[wanas\.kb\][^\n]*ime=(\d+)", out)
    return int(hits[-1]) if hits else 0


def density():
    o = sh("shell", "wm", "density").stdout.decode()
    m = re.search(r"(\d+)", o.split(":")[-1]) or re.search(r"(\d+)", o)
    return int(m.group(1)) if m else 420


def edit_bounds():
    n = next((x for x in nodes() if "EditText" in (x.get("class") or "")), None)
    if not n: return None
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
    return l, t, r, b


m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])
DENS = density()
rec("device", True, f"{W}x{H} density={DENS}")
save()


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

# نفتح محادثة مع QA2 (بنفس رابط المحادثة المباشر)
opened = False
for _try in range(3):
    go("messages", 8)
    if "الونسة" in text() or "محادثات" in text(): opened = True
    first = None
    for n in nodes():
        if n.get("clickable") == "true" and "محادثة" in label(n): first = n; break
    if first: tap_node(first); time.sleep(8)
    if edit_bounds(): break
if not edit_bounds():
    # مسار احتياطي: بحث في الونسة عن QA2
    tap_f(0.5, 0.2); time.sleep(1.5)
    sh("shell", "input", "text", "wanas"); time.sleep(3)
    first = next((n for n in nodes() if n.get("clickable") == "true" and "wanas" in label(n).lower()), None)
    if first: tap_node(first); time.sleep(8)
shot("01-chat")
eb = edit_bounds()
rec("chat-open", bool(eb), "input bounds=" + str(eb))
save()
if not eb:
    print("\n".join(res)); raise SystemExit

# نفتح الكيبورد
l, t, r, b = eb
tap_f((l + r) / 2.0 / W, (t + b) / 2.0 / H)
time.sleep(4)
shot("02-kb-open")
ime = kb_dp()
px = int(round(ime * DENS / 160.0)) if ime else 0
kb_top = H - px if px else 0
eb2 = edit_bounds()
if eb2:
    l2, t2, r2, b2 = eb2
    above = b2 <= kb_top + 12 and t2 > 0
    rec("composer-above-keyboard", bool(px and above), f"ime={ime}dp ({px}px) kb_top={kb_top} input_bottom={b2} screen_h={H}")
    rec("keyboard-shown", px > 0, f"ime={ime}dp")
else:
    rec("composer-above-keyboard", False, "no input node while keyboard open")
save()

# نقفل الكيبورد ونتأكد إن كل حاجة رجعت
sh("shell", "input", "keyevent", "4"); time.sleep(3)
shot("03-kb-closed")
eb3 = edit_bounds()
if eb3:
    l3, t3, r3, b3 = eb3
    rec("composer-back-after-close", b3 > H * 0.6, f"input_bottom={b3} screen_h={H}")
else:
    rec("composer-back-after-close", False, "input missing after close")
save()

# نبعت رسالة والكيبورد مفتوح للتأكد إن الزحلقة لآخر رسالة شغالة
try:
    tap_f(0.5, 0.62); time.sleep(2.5)
    body = "kb" + str(int(time.time()) % 100000)
    sh("shell", "input", "text", body); time.sleep(1.5)
    snd = exact("إرسال") or find("إرسال")
    if snd: tap_node(snd)
    time.sleep(5); shot("04-sent-with-kb")
    rec("send-with-keyboard", body in text(), "bubble visible=" + str(body in text()))
except Exception as e:
    rec("send-with-keyboard", False, "exception: " + str(e)[:150])
save()
print("\n".join(res))
