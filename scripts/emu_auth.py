#!/usr/bin/env python3
"""إثبات التسجيل وكود التحقق من جوه التطبيق على المحاكي:
تسجيل بإيميل جديد -> كود غلط (لازم رسالة عربية) -> الكود الصح من الإنبوكس الحقيقي -> دخول.
بيكتب sweep/results_auth.txt والصور في sweep/au-*.png"""
import os, re, time, json, subprocess, urllib.request, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()

PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
res = []
TS = int(time.time())
BOX = f"wanasnew{TS}"
EMAIL = f"{BOX}@mailinator.com"
USER = f"wanasqa{TS % 100000}"
PASSWORD = f"Wn!{TS}aZ9"  # بيتولد لكل جولة، مش سر ثابت

def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/au-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def nodes():
    for _ in range(6):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK:
                sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(2)
    return []
def label(n): return (n.get("text") or "") + " " + (n.get("content-desc") or "")
def text(): return " ".join(label(n) for n in nodes())
def find(t, ns=None):
    for n in (ns or nodes()):
        if t in label(n): return n
def bounds(n): return list(map(int, re.findall(r"\d+", n.get("bounds"))))
def tap_node(n):
    l, t, r, b = bounds(n); sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def tap(t, wait=1.5):
    n = find(t)
    if not n: return False
    tap_node(n); time.sleep(wait); return True
def go(route, wait=8):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG); time.sleep(wait)
def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " " + n + " " + note)
def http_json(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "wanas-ci"}), timeout=20) as r:
            return json.loads(r.read().decode("utf8", "ignore"))
    except Exception:
        return None
def fetch_code(started):
    for i in range(30):
        time.sleep(6)
        d = http_json(f"https://www.mailinator.com/api/v2/domains/public/inboxes/{BOX}")
        msgs = (d or {}).get("msgs") or []
        if msgs:
            mid = msgs[0].get("id")
            m = http_json(f"https://www.mailinator.com/api/v2/domains/public/inboxes/{BOX}/messages/{mid}")
            body = "\n".join([p.get("body") or "" for p in (m or {}).get("parts") or []])
            found = re.findall(r"\b(\d{8})\b", body)
            if found:
                return found[0], int(time.time() - started)
    return None, int(time.time() - started)

sz = sh("shell", "wm", "size").stdout.decode("utf8", "ignore")
m2 = re.findall(r"(\d+)x(\d+)", sz); W, H = int(m2[-1][0]), int(m2[-1][1])
def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)

# ---------- شاشة التسجيل ----------
sh("shell", "pm", "clear", PKG); time.sleep(2)
go("", 14)
time.sleep(3)
shot("00-start")
rec("login-screen", "دخول" in text(), "")
if not tap("اعمل واحد", 2):
    tap("معندكش حساب", 2)
time.sleep(2)
shot("01-signup-mode")
rec("signup-mode", "إنشاء الحساب" in text(), "signup form shown")

edits = [n for n in nodes() if "EditText" in (n.get("class") or "")]
edits.sort(key=lambda n: bounds(n)[1])
rec("signup-fields", len(edits) >= 3, f"{len(edits)} fields")
if len(edits) >= 3:
    for node, val in ((edits[0], USER), (edits[1], EMAIL), (edits[2], PASSWORD)):
        tap_node(node); time.sleep(0.6)
        sh("shell", "input", "text", val); time.sleep(0.8)
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
shot("02-signup-filled")
started = time.time()
tap("إنشاء الحساب وطلب كود", 6)
time.sleep(6)
shot("03-after-signup")
rec("signup-submitted", "كود التأكيد" in text() or "أكّد بريدك" in text(), "verify screen")

# ---------- كود غلط ----------
ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
if ed: tap_node(ed); time.sleep(0.6)
sh("shell", "input", "text", "00000000"); time.sleep(1)
sh("shell", "input", "keyevent", "111"); time.sleep(1)
tap("تأكيد البريد", 6)
shot("04-wrong-code")
tw = text()
rec("wrong-code-arabic-error", any(k in tw for k in ("الكود غير صحيح", "الكود مش مظبوط", "انتهت صلاحيته", "جرّب تاني")), "Arabic error, no English")
rec("no-english-error", "Invalid" not in tw and "invalid" not in tw and "expired" not in tw.lower(), "no raw English error on screen")

# ---------- الكود الصح ----------
code, secs = fetch_code(started)
rec("email-arrived", bool(code), f"code in {secs}s")
if code:
    ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
    if ed: tap_node(ed); time.sleep(0.6)
    for _ in range(10): sh("shell", "input", "keyevent", "67")
    sh("shell", "input", "text", code); time.sleep(1)
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    shot("05-code-filled")
    tap("تأكيد البريد", 8)
    time.sleep(8)
    shot("06-after-confirm")
    t2 = text()
    rec("account-created-and-signed-in", ("دخول" not in t2) and any(k in t2 for k in ("الرئيسية", "ونسة", "الونسة", "فيديو")), "signed in after confirming")

open(f"{OUT}/results_auth.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
print("email used:", EMAIL)
