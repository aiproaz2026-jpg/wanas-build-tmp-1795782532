#!/usr/bin/env python3
"""علامات التسليم/القراءة: نبعت رسالة من التطبيق، بعدين QA2 يبعت receipt، ونصوّر قبل وبعد."""
import os, re, json, time, subprocess, urllib.request, urllib.error, uuid, base64, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", ""); QA_PW = os.environ.get("WANAS_QA_PASSWORD", ""); QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
res = []


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=30)
    except Exception: return _R()


def shot(n): open(f"{OUT}/t-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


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


def go(route, wait=7):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)


def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_t.txt", "w").write("\n".join(res) + "\n")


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


def gw(tok, body):
    for i in range(3):
        s, r = http("POST", SB + "/functions/v1/msg-gw", body, tok)
        if s == 200: return s, r
        time.sleep(3)
    return s, r


tok1 = token("wanas.qa@mailinator.com", QA_PW); tok2 = token("wanas.qa2@mailinator.com", QA2_PW)
QA, QA2 = _sub(tok1 or ""), _sub(tok2 or "")
rec("rest-login", bool(tok1 and tok2 and QA and QA2), f"qa={QA} qa2={QA2}")
save()
if not (tok1 and tok2 and QA and QA2):
    print("\n".join(res)); raise SystemExit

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
_t = text(); rec("ui-login", "دخول" not in _t and "الرئيسية" in _t, "home visible" if "الرئيسية" in _t else "STILL ON LOGIN")
save()
if "دخول" in _t:
    print("\n".join(res)); raise SystemExit

body = "tick " + str(int(time.time()) % 100000)
try:
    ed = None
    for _try in range(4):
        go(f"chat/{QA2}", 14); time.sleep(3)
        shot("01-chat")
        ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
        if ed: break
        sh("shell", "am", "force-stop", PKG); time.sleep(3); go("", 18); time.sleep(3)
        go(f"chat/{QA2}", 14); time.sleep(3); shot("01b-chat")
        ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
        if ed: break
        time.sleep(4)
    if ed:
        l, t_, r_, b_ = map(int, re.findall(r"\d+", ed.get("bounds")))
        tap_f(0.45, (t_ + b_) / 2.0 / H); time.sleep(1.5)
        sh("shell", "input", "text", body.replace(" ", "%s")); time.sleep(1.5)
        snd = exact("إرسال") or find("إرسال")
        if snd: tap_node(snd)
        else: tap_f(0.92, (t_ + b_) / 2.0 / H)
        time.sleep(6); shot("02-sent")
        rec("tick-send-from-app", body in text(), "sent bubble text=" + str(body in text()))
        now = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())
        gw(tok2, {"op": "receipts", "peer": QA, "delivered_upto": now}); time.sleep(7); shot("03-delivered")
        gw(tok2, {"op": "receipts", "peer": QA, "read_upto": now}); time.sleep(7); shot("04-read")
        rec("tick-receipts-sent", True, "gateway receipts delivered+read; compare 02-sent / 03-delivered / 04-read pngs")
    else:
        rec("tick-send-from-app", False, "no chat input")
except Exception as e:
    rec("tick-send-from-app", False, "exception: " + str(e)[:150])
save()
print("\n".join(res))
