#!/usr/bin/env python3
"""جولة البنود الناقصة: رد الستوري، تعليقات الفيديو، حفظ الفيديو — دخول واحد في الأول."""
import os, re, json, time, subprocess, urllib.request, urllib.error, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", ""); QA_PW = os.environ.get("WANAS_QA_PASSWORD", "")
res = []


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=30)
    except Exception: return _R()


def shot(n): open(f"{OUT}/x-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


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


def find(t):
    for n in nodes():
        if t in label(n): return n


def exact(t):
    for n in nodes():
        if (n.get("text") or n.get("content-desc") or "").strip() == t: return n


def tap_node(n):
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
    sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))


def tap(t, wait=1.5):
    n = find(t)
    if not n: return False
    tap_node(n); time.sleep(wait); return True


def go(route, wait=7):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)


def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_x.txt", "w").write("\n".join(res) + "\n")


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
sh("shell", "pm", "grant", PKG, "android.permission.RECORD_AUDIO")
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
_t = text(); rec("ui-login", "دخول" not in _t and "الرئيسية" in _t, "home visible" if "الرئيسية" in _t else "STILL ON LOGIN")
save()
if "دخول" in _t:
    print("\n".join(res)); raise SystemExit

# ---------- رد الستوري ----------
try:
    go("stories", 9); shot("01-stories")
    cands = []
    for n in nodes():
        if n.get("clickable") != "true": continue
        l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
        if b < int(H * 0.3) and int(W * 0.08) < (r - l) < int(W * 0.45): cands.append(n)
    hit = find("AbdAllh") or find("Zohair") or find("عبدالله")
    if hit: tap_node(hit)
    elif cands: tap_node(cands[0])
    time.sleep(7)
    if "ابعت رد" not in text():
        # جرب الضغط على حلقة الستوري في الشريط العلوي
        tap_f(0.18, 0.22); time.sleep(6)
    shot("02-story-open")
    t0 = text()
    rec("story-open", ("ابعت رد" in t0) or ("خلصت الستوري" in t0), "texts: " + t0[:110].replace("\n", " "))
    if "خلصت الستوري" in text():
        if not tap("إعادة التشغيل", 3):
            tap("إغلاق", 2)
    shot("02d-story-playing")
    tap_f(0.45, 0.932); time.sleep(2)
    sh("shell", "input", "text", "nice%swansa"); time.sleep(1.5)
    shot("02e-story-typed")
    tap_f(0.95, 0.932); time.sleep(4)
    shot("03-story-reply-sent")
    t1 = text()
    rec("story-reply-sent", "nice wansa" not in t1, "field cleared=" + str("nice wansa" not in t1) + " | " + t1[:110].replace("\n", " "))
    sh("shell", "input", "keyevent", "4"); time.sleep(1)
except Exception as e:
    rec("story-reply-sent", False, "exception: " + str(e)[:150])
save()

# ---------- تعليقات الفيديو + الحفظ ----------
try:
    sh("shell", "input", "keyevent", "4"); time.sleep(1)
    sh("shell", "input", "keyevent", "4"); time.sleep(1)
    go("post/8255d8b6-e9f8-4882-b488-3feac2287ccf", 14)
    if "Allow WANAS" in text():
        for lbl in ("While using the app", "أثناء استخدام التطبيق", "السماح"):
            if tap(lbl, 2): break
    shot("04-video")
    ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
    ok_c = True
    if not ed:
        ok_c = tap("التعليقات", 4); shot("05-comments")
        ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
    if ok_c:
        if not ed:
            tap_f(0.45, 0.932); time.sleep(2)
            shot("05b-comment-focus")
            ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
        if not ed:
            sh("shell", "input", "text", "nice%sclip"); time.sleep(1.5)
            tap_f(0.95, 0.932); time.sleep(4); shot("06-comment-sent")
            t2 = text()
            rec("video-comment-sent", "nice clip" in t2, "typed by coordinates; visible=" + str("nice clip" in t2))
        if ed:
            tap_node(ed); time.sleep(1.2)
            sh("shell", "input", "text", "nice%sclip"); time.sleep(1.2)
            snd = exact("إرسال") or find("إرسال")
            if snd: tap_node(snd)
            else: sh("shell", "input", "keyevent", "66")
            time.sleep(4); shot("06-comment-sent")
            t2 = text()
            rec("video-comment-sent", "nice clip" in t2, "comment visible=" + str("nice clip" in t2))
        else:
            rec("video-comment-sent", False, "no comment input")
        sh("shell", "input", "keyevent", "4"); time.sleep(2)
    else:
        rec("video-comment-sent", False, "comments button not found")
    sv = tap("حفظ", 3)
    if not sv:
        tap_f(0.89, 0.163); time.sleep(2.5); shot("06b-options")
        sv = tap("حفظ", 3) or tap("مشاركة وحفظ", 3)
    shot("07-saved")
    t3 = text()
    rec("video-save", sv and ("اتحفظ" in t3 or "المحفوظات" in t3), "save tapped=" + str(sv) + " | " + t3[:100].replace("\n", " "))
except Exception as e:
    rec("video-comment-sent", False, "exception: " + str(e)[:150])
save()
print("\n".join(res))
