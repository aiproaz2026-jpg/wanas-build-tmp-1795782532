#!/usr/bin/env python3
"""Story reply composer vs keyboard: open another user's story, tap the reply bar,
screenshot with the keyboard up and measure that the reply bar sits above it."""
import os, re, json, time, subprocess, urllib.request, urllib.error, base64, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", ""); QA_PW = os.environ.get("WANAS_QA_PASSWORD", ""); QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
res = []
IME = 336
RING = "\u0627\u0644\u0642\u0635\u0629"
REPLY = "\u0627\u0628\u0639\u062a \u0631\u062f"
PLACE = "\u0627\u0643\u062a\u0628"


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a, t=25):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t)
    except Exception: return _R()


def shot(n): open(f"{OUT}/kbs-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def nodes(tries=3):
    for _ in range(tries):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml", t=20)
                x = sh("shell", "cat", "/sdcard/u.xml", t=15).stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK: sh("shell", "pkill", "-f", "uiautomator", t=10)
            time.sleep(1.0)
    return []


def label(n): return ((n.get("text") or "") + " " + (n.get("content-desc") or "")).strip()
def text(): return " ".join(label(n) for n in nodes())
def bounds(n):
    b = re.findall(r"\d+", n.get("bounds") or "")
    return tuple(map(int, b)) if len(b) == 4 else None
def tap_node(n):
    l, t, r, b = bounds(n)
    sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def go(route, wait=10):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + "wanas:///" + route + "'", PKG)
    time.sleep(wait)
def rec(n, ok, note=""):
    res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_kbs.txt", "w").write("\n".join(res) + "\n")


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


tok1 = token("wanas.qa@mailinator.com", QA_PW); tok2 = token("wanas.qa2@mailinator.com", QA2_PW)
QA, QA2 = _sub(tok1 or ""), _sub(tok2 or "")
rec("rest-login", bool(QA and QA2), "qa=" + str(QA))
sdk = sh("shell", "getprop", "ro.build.version.sdk").stdout.decode().strip()
m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode("utf8", "ignore")); W, H = int(m[-1][0]), int(m[-1][1])
rec("screen", True, str(W) + "x" + str(H) + " ime=" + str(IME) + " api=" + sdk)
save()
if not (QA and QA2):
    raise SystemExit


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.9)


sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
try: sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
except Exception: pass

st, srow = http("POST", SB + "/rest/v1/stories", {
    "user_id": QA2, "media_url": "seed/story-agent.jpg", "media_type": "image",
    "caption": "story kb test", "audience": "public",
    "expires_at": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime(time.time() + 86400)),
}, tok2, {"Prefer": "return=representation"})
sid = srow[0]["id"] if isinstance(srow, list) and srow else None
rec("story-seeded", bool(sid), "http " + str(st) + " id=" + str(sid))
save()

sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(40)
for _i in range(8):
    if ("\u062f\u062e\u0648\u0644" in text()) or ("\u0627\u0644\u0631\u0626\u064a\u0633\u064a\u0629" in text()) or ("\u0627\u0644\u0648\u0646\u0633\u0629" in text()): break
    time.sleep(15)
save()

go("user/" + str(QA2), 12); time.sleep(3)
ring = next((n for n in nodes() if RING in (n.get("content-desc") or "")), None)
if ring:
    tap_node(ring); time.sleep(6)
else:
    tap_f(0.85, 0.215); time.sleep(6)
shot("01-story")
rec("story-open", ("\u0627\u063a\u0644\u0627\u0642" in text()) or (REPLY in text()) or (PLACE in text()), text()[:120])
save()

# شريط الرد في الستوري مش بيبان في شجرة uiautomator على كل البنيات، فبندوس على مكانه الثابت (آخر الشاشة)
# لو الستوري خلص وظهرت شاشة «خلصت الستوري» نعيد تشغيله الأول
if "\u062e\u0644\u0635\u062a" in text():
    rs = next((n for n in nodes() if "\u0625\u0639\u0627\u062f\u0629" in label(n)), None)
    if rs:
        tap_node(rs); time.sleep(2.5)
bar = next((n for n in nodes() if REPLY in label(n) or (PLACE in label(n))), None)
if not bar:
    bar = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
rec("reply-bar-found", bool(bar), label(bar)[:60] if bar else "coordinate tap")
save()
TAPS = [0.937, 0.925, 0.910, 0.895, 0.880]


def lift_now():
    lg = sh("shell", "logcat", "-d", "-s", "ReactNativeJS").stdout.decode("utf8", "ignore")
    v = 0
    for l in lg.splitlines():
        if "wanas.kb" in l:
            m4 = re.search(r"lift=(\d+)", l)
            if m4: v = int(m4.group(1))
    return v


if bar:
    tap_node(bar)
    time.sleep(3)
    shot("02-kb-open")
    if lift_now() == 0:
        for fy in TAPS:
            tap_f(0.5, fy); time.sleep(1.6)
            if lift_now() > 0: break
else:
    # مش بنلاقي شريط الرد في شجرة أندرويد، فبندوس على مكانه المحتمل لحد ما الكيبورد يفتح
    for fy in TAPS:
        tap_f(0.5, fy); time.sleep(2.0)
        if lift_now() > 0: break
    shot("02-kb-open")
time.sleep(1)
sh("shell", "input", "text", "kbstory")
time.sleep(1.5)
shot("03-kb-typing")
log = sh("shell", "logcat", "-d", "-s", "ReactNativeJS").stdout.decode("utf8", "ignore")
def _lift(lines):
    v = 0
    for l in lines:
        m3 = re.search(r"lift=(\d+)", l)
        if m3: v = int(m3.group(1))
    return v
kbl = [l for l in log.splitlines() if "wanas.kb" in l][-6:]
if _lift(kbl) == 0:
    # محاولة تانية: الدوس على مكان شريط الرد بالظبط
    tap_f(0.5, 0.937); time.sleep(2.5)
    sh("shell", "input", "text", "kbstory"); time.sleep(1.5)
    shot("03-kb-typing")
    log = sh("shell", "logcat", "-d", "-s", "ReactNativeJS").stdout.decode("utf8", "ignore")
    kbl = [l for l in log.splitlines() if "wanas.kb" in l][-6:]
rec("kb-log", bool(kbl), " || ".join(kbl)[-260:])
lift = 0
for l in kbl:
    m2 = re.search(r"lift=(\d+)", l)
    if m2: lift = int(m2.group(1))
rec("kb-lift-positive", lift > 0, "lift=" + str(lift) + " ime=" + str(IME))
save()
print("\n".join(res))
