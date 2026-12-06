#!/usr/bin/env python3
"""الكيبورد في الشات بين طرفين — قياس بصري حقيقي:
بيفتح الشات، يدوس على خانة الكتابة، يستنى الكيبورد يظهر، ويصوّر.
القياس: آخر خانة كتابة لازم تكون فوق الكيبورد (input_bottom <= H - ime + 40).
وبيقرا كمان سطور [wanas.kb] من اللوجكات (ime/shrink/lift) في نفس اللحظة.
"""
import os, re, json, time, subprocess, urllib.request, urllib.error, base64, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", ""); QA_PW = os.environ.get("WANAS_QA_PASSWORD", ""); QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
res = []
IME = 336


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a, t=25):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t)
    except Exception: return _R()


def shot(n): open(f"{OUT}/kbc-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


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
def exact(t):
    for n in nodes():
        if (n.get("text") or n.get("content-desc") or "").strip() == t: return n
def tap_node(n):
    l, t, r, b = bounds(n)
    sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def go(route, wait=10):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)
def rec(n, ok, note=""):
    res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_kbc.txt", "w").write("\n".join(res) + "\n")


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
rec("rest-login", bool(QA and QA2), f"qa={QA}")
sdk = sh("shell", "getprop", "ro.build.version.sdk").stdout.decode().strip()
m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode("utf8", "ignore")); W, H = int(m[-1][0]), int(m[-1][1])
rec("screen", True, f"{W}x{H} ime={IME} api={sdk}")
save()
if not (QA and QA2):
    
# --- شريط المرفقات (+): لازم يفتح وفوق الكيبورد، مش وراه
try:
    for _ in range(3):
        if "mode=sticky" in _badge():
            break
        btn = _mode_btn()
        if not btn:
            break
        tap_node(btn)
        time.sleep(2.5)
    b2 = _composer_bottom()
    if b2:
        sh("shell", "input", "tap", "540", str(b2 - 20))
        time.sleep(2.0)
    more = None
    for n in nodes():
        if "المزيد" in label(n):
            more = n
            break
    if more:
        tap_node(more)
        time.sleep(2.0)
    shot("04-tray")
    bd = _badge()
    kt = re.search(r"kT=(-?\d+)", bd)
    ktv = int(kt.group(1)) if kt else 0
    tiles = [n for n in nodes() if (n.get("text") or "").strip() in ("صورة", "فيديو", "ملف", "كاميرا", "الملفات", "الصور")]
    labels = [(n.get("text") or n.get("content-desc") or "").strip() for n in tiles]
    boxes = [bounds(n) for n in tiles if bounds(n)]
    above = bool(boxes) and all(b[3] <= ktv + 10 for b in boxes)
    rec("tray-open-above-kb", bool(tiles) and above, f"tiles={labels[:5]} kT={ktv} bottoms={[b[3] for b in boxes][:5]}")
    save()
except Exception as e:
    rec("tray-open-above-kb", False, str(e)[:80])
    save()

print("\n".join(res)); raise SystemExit


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.9)


sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
try: sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
except Exception: pass


def boot_ready():
    t = text()
    return ("دخول" in t) or ("الرئيسية" in t) or ("الونسة" in t)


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

sh("shell", "logcat", "-c")
go(f"chat/{QA2}", 14); time.sleep(3)
def composer_node():
    ns = nodes()
    for n in ns:
        if "EditText" in (n.get("class") or ""): return n
    # التطبيق بيعرض الكومبوزر كنص مكان الدخول مش كلاس EditText
    for n in ns:
        t = (n.get("text") or "") + " " + (n.get("content-desc") or "")
        if "\u0627\u0643\u062a\u0628" in t or "\u0644\u0645\u0646\u0634\u0646" in t: return n
    return None

box = composer_node()
if not box:
    go(f"chat/{QA2}", 12); time.sleep(4)
    box = composer_node()
opened = ("\u0627\u0644\u0648\u0646\u0633\u0629" in text()) or bool(box)
rec("chat-open", opened, "API " + sdk + (" node" if box else " coordinate tap"))
shot("00-chat")
save()

# الكومبوزر مش بيبان في شجرة uiautomator على بعض الأجهزة، فبندوس على مكانه الثابت تحت
if box:
    tap_node(box)
else:
    tap_f(0.5, 0.91)
time.sleep(3)
shot("01-kb-open")
time.sleep(1)
sh("shell", "input", "text", "kbprobe")
time.sleep(1.5)
shot("02-kb-typing")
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

# ---- سويتش طرق رفع الشريط: JS -> NAT -> STK (نسخة التشخيص) ----
def _badge():
    for n in nodes():
        t = (n.get("text") or "").strip()
        if t.startswith("mode="):
            return t
    return ""


def _mode_btn():
    for n in nodes():
        t = (n.get("text") or "").strip()
        d = (n.get("content-desc") or "").strip()
        if t in ("JS", "NAT", "STK") or d == "kb mode":
            return n
    return None


def _composer_bottom():
    best = None
    for n in nodes():
        if "EditText" in (n.get("class") or ""):
            b = bounds(n)
            if b and (best is None or b[3] > best):
                best = b[3]
    return best


try:
    H = int(re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode("utf8", "ignore"))[0][1])
except Exception:
    H = 2400
for want in ("tap1", "tap2", "tap3"):
    btn = _mode_btn()
    if not btn:
        rec("mode-" + want + "-tap", False, "mode button not in tree")
        save()
        break
    tap_node(btn)
    time.sleep(2.5)
    b2 = _composer_bottom()
    if b2:
        sh("shell", "input", "tap", "540", str(b2 - 20))
        time.sleep(2.5)
    bd = _badge()
    mo = re.search(r"mode=([a-z]+)", bd)
    name = mo.group(1) if mo else want
    shot("03-mode-" + name)
    cb = re.search(r"cB=(-?\d+)", bd)
    kt = re.search(r"kT=(-?\d+)", bd)
    okpos = bool(cb and kt) and int(cb.group(1)) > 0 and int(cb.group(1)) <= int(kt.group(1)) + 10
    rec("mode-" + name + "-composer-above-kb", okpos, bd)
    save()
print("\n".join(res))
