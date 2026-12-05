#!/usr/bin/env python3
"""يتأكد إن أرقام الكيبورد بتوصل السيرفر أول ما الشات يفتح (kb:open) وأول ما الكيبورد يظهر (kb:shown).
مش بيعتمد على الشاشة — بيتأكد من عدد السطور اللي اتسجلت بعد فتح الشات."""
import os, re, time, subprocess, urllib.request, json, base64, xml.etree.ElementTree as ET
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


def shot(n): open(f"{OUT}/kbo-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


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
def save(): open(f"{OUT}/results_kbopen.txt", "w").write("\n".join(res) + "\n")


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


tok2 = token("wanas.qa2@mailinator.com", QA2_PW); QA2 = _sub(tok2 or "")
m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])
sdk = sh("shell", "getprop", "ro.build.version.sdk").stdout.decode().strip()


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.9)


def boot_ready():
    t = text()
    return ("دخول" in t) or ("الرئيسية" in t) or ("الونسة" in t) or ("قرأت وموافق" in t)


def kb_log():
    """سطور بلاغ الكيبورد من logcat (تأكيد على الجهاز نفسه)."""
    d = sh("shell", "logcat", "-d", "-s", "ReactNativeJS:*").stdout.decode("utf8", "ignore")
    return [l for l in d.splitlines() if "report=" in l]


sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
sh("shell", "logcat", "-c")

sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(40)
_ready = False
for _i in range(8):
    if boot_ready(): _ready = True; break
    time.sleep(15)
if not _ready:
    shot("boot-blank")
    sh("shell", "am", "force-stop", PKG); time.sleep(3)
    sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
    time.sleep(45)
    for _i in range(8):
        if boot_ready(): _ready = True; break
        time.sleep(15)
rec("app-booted", _ready, "API " + sdk)
save()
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

# افتح الشات واقعد ١٢ ثانية (البلاغ بيتبعت أول ما الشاشة تفتح)
go(f"chat/{QA2}", 14); time.sleep(6); shot("01-chat-open")
logs = kb_log()
opened = [l for l in logs if "report=open" in l]
rec("kb-open-reported", bool(opened), (opened[-1][-160:] if opened else "no report=open line"))
save()

# افتح الكيبورد (دوس على مربع الكتابة) واستنى بلاغ kb:shown
box = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
if box:
    tap_node(box); time.sleep(8); shot("02-kb-open")
logs2 = kb_log()
shown = [l for l in logs2 if "report=shown" in l]
rec("kb-shown-reported", bool(shown), (shown[-1][-160:] if shown else "no report=shown line"))
save()
rec("kb-numbers-nonzero", any("ime=0 " not in l for l in shown), str([l[-90:] for l in shown[:2]]))
save()
print("\n".join(res))
