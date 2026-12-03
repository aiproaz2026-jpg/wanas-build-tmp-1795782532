#!/usr/bin/env python3
"""تجربة الدخول بحساب جوجل على المحاكي: نفتح الشاشة، نضغط زر جوجل، ونسجّل كل خطوة
بصورة + نص الشاشة، ولو الإيميل/الباسورد متوفرين في البيئة نكمل الخطوات.
النتيجة في sweep/results_google.txt"""
import os, re, subprocess, time, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"
OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
EMAIL = os.environ.get("GOOGLE_EMAIL", "")
PW = os.environ.get("GOOGLE_PASSWORD", "")

def sh(*a, **k):
    return subprocess.run(["adb", *a], capture_output=True, **k)
def shot(name):
    open(f"{OUT}/{name}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def dump():
    for _ in range(3):
        sh("shell", "uiautomator", "dump", "/sdcard/g.xml")
        x = sh("shell", "cat", "/sdcard/g.xml").stdout.decode("utf8", "ignore")
        try:
            return ET.fromstring(x[x.index("<?xml"):] if "<?xml" in x else x)
        except Exception:
            time.sleep(1)
    return None
def nodes():
    r = dump()
    return list(r.iter("node")) if r is not None else []
def center(n):
    m = re.findall(r"\d+", n.get("bounds") or "")
    l, t, rr, b = map(int, m[:4])
    return (l + rr) // 2, (t + b) // 2
def find(txt):
    for n in nodes():
        for k in ("text", "content-desc", "hint"):
            if txt in (n.get(k) or ""):
                return n
    return None
def tap_text(txt):
    n = find(txt)
    if not n:
        return False
    x, y = center(n); sh("shell", "input", "tap", str(x), str(y)); return True
def screen_text():
    return " ".join(((n.get("text") or "") + " " + (n.get("content-desc") or "")) for n in nodes())
def wm():
    m = re.search(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode())
    return int(m.group(1)), int(m.group(2))
W, H = wm()
def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(1)
def focus():
    o = sh("shell", "dumpsys", "window").stdout.decode("utf8", "ignore")
    m = re.search(r"mCurrentFocus=([^\n]+)", o)
    return m.group(1).strip() if m else ""

res = []
def rec(name, ok, note=""):
    res.append(f"{'PASS' if ok else 'FAIL'} {name} {note}".strip())
    print(res[-1], flush=True)
    open(f"{OUT}/results_google.txt", "w").write("\n".join(res) + "\n")

sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1"); time.sleep(35)
shot("g1-login"); rec("login screen", True, focus()[:80])

tapped = tap_text("دخول بحساب جوجل") or tap_text("جوجل")
if not tapped:
    tap_f(0.5, 0.658)
rec("google button tapped", tapped, "")
time.sleep(15); shot("g2-google-page")
rec("after tap focus", True, focus()[:100])
t = screen_text()
shot("g2b-text")
open(f"{OUT}/g2-text.txt", "w").write(t[:4000])
for probe in ["Choose an account", "اختيار حساب", "Sign in", "تسجيل الدخول", "Email or phone", "البريد الإلكتروني أو الهاتف",
              "couldn't sign you in", "browser or app may not be secure", "غير آمن", "Add account", "إضافة حساب"]:
    if probe.lower() in t.lower():
        rec("google page marker", True, probe)

# لو ظهرت خانة الإيميل ووصلنا الإيميل، نكمل
if EMAIL and ("Email or phone" in t or "البريد الإلكتروني أو الهاتف" in t or "Sign in" in t):
    for n in nodes():
        if (n.get("class") or "").endswith("EditText"):
            x, y = center(n); sh("shell", "input", "tap", str(x), str(y)); break
    time.sleep(1); sh("shell", "input", "text", EMAIL); time.sleep(1)
    shot("g3-email-filled")
    tap_text("Next") or tap_text("التالي") or sh("shell", "input", "keyevent", "66")
    time.sleep(12); shot("g4-after-email"); t = screen_text()
    open(f"{OUT}/g4-text.txt", "w").write(t[:4000])
    if PW:
        for n in nodes():
            if (n.get("class") or "").endswith("EditText"):
                x, y = center(n); sh("shell", "input", "tap", str(x), str(y)); break
        time.sleep(1); sh("shell", "input", "text", PW.replace("!", "\\!")); time.sleep(1)
        shot("g5-password-filled")
        tap_text("Next") or tap_text("التالي") or sh("shell", "input", "keyevent", "66")
        time.sleep(15); shot("g6-after-password"); t = screen_text()
        open(f"{OUT}/g6-text.txt", "w").write(t[:4000])
        for step in range(4):
            for label in ["Continue", "Allow", "متابعة", "السماح", "Confirm", "تأكيد", "I agree", "موافق"]:
                if tap_text(label):
                    time.sleep(6); shot(f"g7-consent-{step}"); break
        time.sleep(10); shot("g8-back-in-app"); rec("final focus", True, focus()[:100])
        t2 = screen_text()
        rec("returned to app", PKG in focus() or "ونس" in t2 or "الرئيسية" in t2, "")

rec("screenshots", True, "g1..g8")
open(f"{OUT}/results_google.txt", "w").write("\n".join(res) + "\n")
print("done", flush=True)
