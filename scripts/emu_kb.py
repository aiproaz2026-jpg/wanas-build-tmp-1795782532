#!/usr/bin/env python3
"""إثبات الكيبورد في محادثة حقيقية — بدون الاعتماد على uiautomator (بيفشل على الشاشات المتحركة).

الطريقة: نفتح شات QA2 برابط مباشر، نضغط مربع الكتابة بالإحداثيات، نقرا حالة الكيبورد من dumpsys،
ونصوّر. الحكم النهائي من اللقطة نفسها: مربع الكتابة لازم يبان فوق الكيبورد."""
import os, re, json, time, subprocess, urllib.request, urllib.error, base64, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", ""); QA_PW = os.environ.get("WANAS_QA_PASSWORD", ""); QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
res = []


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a, t=25):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t)
    except Exception: return _R()


def shot(n): open(f"{OUT}/k-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def nodes():
    for _ in range(2):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml", t=15)
                x = sh("shell", "cat", "/sdcard/u.xml", t=10).stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK: sh("shell", "pkill", "-f", "uiautomator", t=10)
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


def kb_shown():
    o = sh("shell", "dumpsys", "input_method", t=30).stdout.decode("utf8", "ignore")
    return "mInputShown=true" in o


tok1 = token("wanas.qa@mailinator.com", QA_PW); tok2 = token("wanas.qa2@mailinator.com", QA2_PW)
QA, QA2 = _sub(tok1 or ""), _sub(tok2 or "")
rec("rest-login", bool(QA and QA2), f"qa={QA} qa2={QA2}")
save()

m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])
rec("device", True, f"{W}x{H}")
save()


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.9)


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

# ===== محادثة QA2 برابط مباشر =====
if QA2:
    go(f"chat/{QA2}", 14); time.sleep(3)
    if not (find("اكتب ونستك") or find("رسالة")):
        go(f"chat/{QA2}", 10); time.sleep(4)
time.sleep(2); shot("01-chat")
t1 = text()
rec("chat-open", "اكتب ونستك" in t1 or "محادثة" in t1, t1[:140].replace("\n", " "))
save()

# ===== نفتح الكيبورد على مربع الكتابة =====
tap_f(0.45, 0.93); time.sleep(5)
shot("02-kb-open")
shown = kb_shown()
rec("keyboard-shown", shown, f"mInputShown={shown}")
save()

# ===== نكتب ونبعت والكيبورد مفتوح =====
body = "kb" + str(int(time.time()) % 100000)
sh("shell", "input", "text", body); time.sleep(2)
shot("03-typed")
snd = exact("إرسال") or find("إرسال")
if snd:
    tap_node(snd)
else:
    tap_f(0.08, 0.93)
time.sleep(5); shot("04-sent-with-kb")
t2 = text()
rec("send-with-keyboard", body in t2, "bubble visible=" + str(body in t2) + " | " + t2[:120].replace("\n", " "))
save()

# ===== نقفل الكيبورد =====
sh("shell", "input", "keyevent", "4"); time.sleep(3)
shot("05-kb-closed")
rec("keyboard-closed", not kb_shown(), "after back")
save()
# ===== رد الستوري فوق الكيبورد =====
try:
    go("public-stories", 12); time.sleep(3); shot("06-stories")
    eb = next((x for x in nodes() if "EditText" in (x.get("class") or "")), None)
    if not eb:
        # لسه في قائمة القصص: نفتح أول قصة بالضغط في النص، ونجرب تاني
        tap_f(0.5, 0.5); time.sleep(5); shot("06b-story-open")
        eb = next((x for x in nodes() if "EditText" in (x.get("class") or "")), None)
    if not eb:
        # شريط الرد ممكن يكون زرار مش حقل: ندوس على «رد» أو على الشريط تحت
        rb = find("رد") or find("اكتب رد")
        if rb:
            tap_node(rb)
        else:
            tap_f(0.5, 0.955)
        time.sleep(4); shot("06c-story-replybar")
        eb = next((x for x in nodes() if "EditText" in (x.get("class") or "")), None)
    if eb:
        l, t, r, b = map(int, re.findall(r"\d+", eb.get("bounds")))
        before_b = b
        tap_f((l + r) / 2.0 / W, (t + b) / 2.0 / H)
        time.sleep(5); shot("07-story-reply-kb")
        eb2 = next((x for x in nodes() if "EditText" in (x.get("class") or "")), None)
        after_b = int(re.findall(r"\d+", eb2.get("bounds"))[3]) if eb2 else 0
        shown = kb_shown()
        rec("story-reply-above-keyboard", bool(shown and eb2 and after_b < before_b - 80), f"before={before_b} after={after_b} kb={shown}")
    else:
        rec("story-reply-above-keyboard", False, "no reply input on public-stories")
except Exception as e:
    rec("story-reply-above-keyboard", False, "exception: " + str(e)[:150])
save()

# ===== حذف إشعار فردي: نفس مسار RLS اللي التطبيق بيستخدمه =====
try:
    s1, rows = http("GET", SB + "/rest/v1/notifications?select=id,read_at&limit=5", None, tok1)
    if isinstance(rows, list) and rows:
        nid = rows[0]["id"]
        before = len(rows)
        s2, _ = http("DELETE", SB + "/rest/v1/notifications?id=eq." + str(nid), None, tok1)
        s3, after = http("GET", SB + "/rest/v1/notifications?select=id&limit=50", None, tok1)
        gone = isinstance(after, list) and all(r.get("id") != nid for r in after)
        rec("notif-delete-rls", s2 in (200, 204) and gone, f"delete_status={s2} gone={gone} before={before}")
    else:
        rec("notif-delete-rls", False, f"no notifications to test: {str(rows)[:120]}")
except Exception as e:
    rec("notif-delete-rls", False, "exception: " + str(e)[:150])
save()

print("\n".join(res))
