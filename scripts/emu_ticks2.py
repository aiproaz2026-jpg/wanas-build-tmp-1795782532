#!/usr/bin/env python3
"""العلامات (اتبعتت / اتسلمت / اتقرأت) جوه الشات نفسه — مش في قايمة المحادثات.
بنسجّل حالة الرسالة من content-desc بتاع العلامة، وبنصوّر كل مرحلة."""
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


def shot(n): open(f"{OUT}/t2-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def nodes(tries=3):
    for _ in range(tries):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml", t=20)
                x = sh("shell", "cat", "/sdcard/u.xml", t=15).stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK: sh("shell", "pkill", "-f", "uiautomator", t=10)
            time.sleep(1.2)
    return []


def label(n): return ((n.get("text") or "") + " " + (n.get("content-desc") or "")).strip()
def text(): return " ".join(label(n) for n in nodes())
def exact(t):
    for n in nodes():
        if (n.get("text") or n.get("content-desc") or "").strip() == t: return n
def bounds(n):
    b = re.findall(r"\d+", n.get("bounds") or "")
    return tuple(map(int, b)) if len(b) == 4 else None
def tap_node(n):
    l, t, r, b = bounds(n)
    sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def go(route, wait=10):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)


def rec(n, ok, note=""):
    res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_t2.txt", "w").write("\n".join(res) + "\n")


def http(method, url, body=None, tok=None, extra=None):
    h = {"apikey": ANON, "Content-Type": "application/json"}
    if tok: h["Authorization"] = "Bearer " + tok
    if extra: h.update(extra)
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


def tick_label():
    """آخر علامة ظاهرة في الشات: النص اللي في content-desc بتاع زرار الحالة."""
    found = []
    for n in nodes():
        d = (n.get("content-desc") or "").strip()
        if d.startswith("حالة الرسالة"):
            found.append(d)
    return found[-1] if found else None


tok1 = token("wanas.qa@mailinator.com", QA_PW); tok2 = token("wanas.qa2@mailinator.com", QA2_PW)
QA, QA2 = _sub(tok1 or ""), _sub(tok2 or "")
rec("rest-login", bool(QA and QA2), f"qa={QA} qa2={QA2}")
m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])
sdk = sh("shell", "getprop", "ro.build.version.sdk").stdout.decode().strip()
save()


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.9)


sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
go("", 20); time.sleep(4)
for _ in range(3):
    if "دخول" not in text(): break
    tap_f(0.5, 0.435); time.sleep(1.2); sh("shell", "input", "text", "wanas.qa@mailinator.com"); time.sleep(1.2)
    sh("shell", "input", "keyevent", "61"); time.sleep(1.0); sh("shell", "input", "text", QA_PW.replace("!", "\\!")); time.sleep(1.2)
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    b = exact("دخول")
    if b: tap_node(b)
    else: tap_f(0.5, 0.587)
    time.sleep(14)
rec("ui-login", "دخول" not in text(), "API " + sdk)
save()

# نفتح الشات نفسه مع QA2
go(f"chat/{QA2}", 14); time.sleep(3)
if not any("EditText" in (n.get("class") or "") for n in nodes()):
    go(f"chat/{QA2}", 12); time.sleep(4)
opened = any("EditText" in (n.get("class") or "") for n in nodes())
rec("chat-open", opened, "API " + sdk)
shot("00-chat")
save()
if not opened:
    print("\n".join(res)); raise SystemExit

body = "tick2 " + str(int(time.time()) % 100000)
st, rows = http("POST", SB + "/rest/v1/direct_messages", {"sender_id": QA, "recipient_id": QA2, "body": body}, tok1, {"Prefer": "return=representation"})
mid = rows[0]["id"] if isinstance(rows, list) and rows else None
time.sleep(5); shot("01-sent")
t1 = tick_label()
rec("tick-one-sent", bool(mid) and (t1 or "").find("اتبعتت") >= 0, f"http {st} label={t1}")
save()

if mid:
    http("PATCH", f"{SB}/rest/v1/direct_messages?id=eq.{mid}", {"delivered_at": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())}, tok2)
time.sleep(6); shot("02-delivered")
t2 = tick_label()
rec("tick-two-delivered", bool(mid) and (t2 or "").find("اتسلمت") >= 0, f"label={t2}")
save()

if mid:
    http("PATCH", f"{SB}/rest/v1/direct_messages?id=eq.{mid}", {"read_at": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())}, tok2)
time.sleep(6); shot("03-read")
t3 = tick_label()
rec("tick-read", bool(mid) and (t3 or "").find("اتقرأت") >= 0, f"label={t3}")
save()

# هل التطبيق بيعلم الرسائل الجاية إنها مقروءة لما أفتح الشات؟ (اختبار من ناحية QA2 مش ممكن هنا، فبنقيس على QA)
rec("done", True, "compare t2-01-sent / 02-delivered / 03-read")
print("\n".join(res))
