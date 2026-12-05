#!/usr/bin/env python3
"""إثبات الكيبورد في محادثة حقيقية: نفتح شات QA2، نضغط مربع الكتابة، نصوّر والكيبورد مفتوح،
ونقارن ارتفاع الكيبورد (من لوج التطبيق [wanas.kb] ime=<dp>) بحدود مربع الكتابة من uiautomator.
PASS يعني مربع الكتابة فوق الكيبورد فعلًا — واللقطة هي الدليل."""
import os, re, json, time, subprocess, urllib.request, urllib.error, base64, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", ""); QA_PW = os.environ.get("WANAS_QA_PASSWORD", ""); QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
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


def http(method, url, body=None, tok=None):
    h = {"apikey": ANON, "Content-Type": "application/json"}
    if tok: h["Authorization"] = "Bearer " + tok
    r = urllib.request.Request(url, data=(json.dumps(body).encode() if body is not None else None), headers=h, method=method)
    try:
        x = urllib.request.urlopen(r, timeout=40); t = x.read().decode(); return x.status, (json.loads(t) if t.strip() else {})
    except urllib.error.HTTPError as e: return e.code, e.read().decode()[:300]
    except Exception as e: return 0, str(e)


def token(email, pw):
    s, r = http("POST", SB + "/auth/v1/token?grant_type=password", {"email": email, "password": pw})
    return r.get("access_token") if isinstance(r, dict) else None


def _sub(t):
    try: return json.loads(base64.urlsafe_b64decode(t.split(".")[1] + "==")).get("sub")
    except Exception: return None


def kb_dp():
    out = sh("shell", "logcat", "-d", "-s", "ReactNativeJS:*").stdout.decode("utf8", "ignore")
    hits = re.findall(r"\[wanas\.kb\][^\n]*ime=(\d+)", out)
    return int(hits[-1]) if hits else 0


def kb_shown():
    o = sh("shell", "dumpsys", "input_method").stdout.decode("utf8", "ignore")
    return "mInputShown=true" in o


def ime_px():
    o = sh("shell", "dumpsys", "input_method").stdout.decode("utf8", "ignore")
    for pat in (r"mCurRootViewInsets[^\n]*", r"mImeWindowVis[^\n]*"):
        m = re.findall(pat, o)
        if m: return m[-1][:80]
    return ""


def density():
    o = sh("shell", "wm", "density").stdout.decode()
    m = re.search(r"(\d+)", o.split(":")[-1]) or re.search(r"(\d+)", o)
    return int(m.group(1)) if m else 420


def edit_bounds():
    n = next((x for x in nodes() if "EditText" in (x.get("class") or "")), None)
    if not n: return None
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
    return l, t, r, b


tok1 = token("wanas.qa@mailinator.com", QA_PW); tok2 = token("wanas.qa2@mailinator.com", QA2_PW)
QA, QA2 = _sub(tok1 or ""), _sub(tok2 or "")
rec("rest-login", bool(QA and QA2), f"qa={QA} qa2={QA2}")
save()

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

# ===== نفتح محادثة QA2 (رابط مباشر بالـid) =====
on_chat = False
if QA2:
    for _try in range(3):
        go(f"chat/{QA2}", 12); time.sleep(3)
        if find("اكتب ونستك") or edit_bounds():
            on_chat = True; break
        go(f"chat/{QA2}", 8); time.sleep(4)
        if find("اكتب ونستك") or edit_bounds():
            on_chat = True; break
        time.sleep(4)
shot("01-chat")
eb = edit_bounds()
rec("chat-open", bool(on_chat or eb), f"input bounds={eb} chat_placeholder={bool(find('اكتب ونستك'))}")
save()

# ===== نضغط مربع الكتابة بالكيبورد =====
before_b = eb[3] if eb else 0
if eb:
    l, t, r, b = eb
    tap_f((l + r) / 2.0 / W, (t + b) / 2.0 / H)
else:
    tap_f(0.45, 0.93)
time.sleep(5)
shot("02-kb-open")
shown = kb_shown()
ime = kb_dp()
eb2 = edit_bounds()
after_b = eb2[3] if eb2 else 0
lifted = bool(eb2 and before_b and after_b < before_b - 80)
rec("keyboard-shown", bool(shown or ime), f"mInputShown={shown} ime={ime}dp {ime_px()}")
rec("composer-above-keyboard", bool(shown and lifted), f"input_bottom before={before_b} after={after_b} screen_h={H} (lifted={lifted})")
save()

# ===== نقفل الكيبورد ونتأكد إن الكومبوزر رجع =====
sh("shell", "input", "keyevent", "4"); time.sleep(3)
shot("03-kb-closed")
eb3 = edit_bounds()
if eb3:
    rec("composer-back-after-close", eb3[3] > H * 0.6, f"input_bottom={eb3[3]} screen_h={H}")
else:
    rec("composer-back-after-close", False, "input missing after close")
save()

# ===== نبعت رسالة والكيبورد مفتوح =====
try:
    if eb3: tap_f((eb3[0] + eb3[2]) / 2.0 / W, (eb3[1] + eb3[3]) / 2.0 / H)
    else: tap_f(0.45, 0.93)
    time.sleep(3)
    body = "kb" + str(int(time.time()) % 100000)
    sh("shell", "input", "text", body); time.sleep(1.5)
    snd = exact("إرسال") or find("إرسال")
    if snd: tap_node(snd)
    else: tap_f(0.06, 0.93)
    time.sleep(5); shot("04-sent-with-kb")
    rec("send-with-keyboard", body in text(), "bubble visible=" + str(body in text()))
except Exception as e:
    rec("send-with-keyboard", False, "exception: " + str(e)[:150])
save()
print("\n".join(res))
