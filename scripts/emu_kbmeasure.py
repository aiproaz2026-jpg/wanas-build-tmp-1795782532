#!/usr/bin/env python3
"""قياس فعلي للكيبورد: مكان مربع الكتابة بالنسبة لأعلى الكيبورد، في الشات وفي رد الستوري.
مش مجرد «الكيبورد ظهر» — بنقرا إطار نافذة الكيبورد من dumpsys window وإطار مربع الكتابة من uiautomator،
وبنقارن الأرقام: آخر مربع الكتابة لازم يكون فوق أول الكيبورد (مش تحته ولا متغطي).
"""
import os, re, json, time, subprocess, urllib.request, urllib.error, base64, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", ""); QA_PW = os.environ.get("WANAS_QA_PASSWORD", ""); QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
res = []; nums = {}


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a, t=25):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t)
    except Exception: return _R()


def shot(n): open(f"{OUT}/m-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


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


def label(n): return (n.get("text") or "") + " " + (n.get("content-desc") or "")
def text(): return " ".join(label(n) for n in nodes())
def exact(t):
    for n in nodes():
        if (n.get("text") or n.get("content-desc") or "").strip() == t: return n
def find(t):
    for n in nodes():
        if t in label(n): return n
def bounds(n):
    b = re.findall(r"\d+", n.get("bounds") or "")
    return tuple(map(int, b)) if len(b) == 4 else None
def tap_node(n):
    l, t, r, b = bounds(n)
    sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def go(route, wait=8):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)


def rec(n, ok, note=""):
    res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)


def save():
    open(f"{OUT}/results_kbm.txt", "w").write("\n".join(res) + "\n")
    json.dump(nums, open(f"{OUT}/kbm.json", "w"), ensure_ascii=False, indent=1)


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


def kb_frame():
    """إطار الكيبورد من insets بتاعة dumpsys window (mType=ime)، وإلا من بلوك نافذة InputMethod.
    بيرجع (top, bottom, evidence_line)."""
    o = sh("shell", "dumpsys", "window", t=50).stdout.decode("utf8", "ignore")
    for pat in (r"mType=ime[^\n]*?frame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]",
                r"type=ime[^\n]*?frame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"):
        m = re.search(pat, o)
        if m:
            top, bot = int(m.group(2)), int(m.group(4))
            if bot > top >= 0:
                return (top, bot), m.group(0)[:200]
    for b in re.split(r"\n  Window #", o):
        if "InputMethod" in b.split("\n")[0]:
            m = re.search(r"\n\s+frame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]", b)
            if m:
                return (int(m.group(2)), int(m.group(4))), "window:" + b.split("\n")[0][:120]
    return None, None


def kb_shown():
    o = sh("shell", "dumpsys", "input_method", t=30).stdout.decode("utf8", "ignore")
    return "mInputShown=true" in o


def measure(tag):
    """يقيس: أعلى الكيبورد، آخر مربع الكتابة، وهل المربع فوق الكيبورد. بيرجع dict."""
    fr, ev = kb_frame(); shown = kb_shown()
    eb = next((x for x in nodes() if "EditText" in (x.get("class") or "")), None)
    bb = bounds(eb) if eb is not None else None
    d = {"tag": tag, "kb_shown": shown, "kb_frame": fr, "edit_bounds": bb, "kb_evidence": ev}
    if not (shown and fr and bb):
        d["verdict"] = "no-data"; return d
    kb_top = fr[0]; edit_bottom = bb[3]; edit_top = bb[1]
    d.update({"kb_top": kb_top, "edit_top": edit_top, "edit_bottom": edit_bottom,
              "gap": kb_top - edit_bottom,
              "above": edit_bottom <= kb_top and edit_top >= 0 and edit_bottom > 0})
    d["verdict"] = "above" if d["above"] else "covered"
    return d


tok1 = token("wanas.qa@mailinator.com", QA_PW); tok2 = token("wanas.qa2@mailinator.com", QA2_PW)
QA, QA2 = _sub(tok1 or ""), _sub(tok2 or "")
rec("rest-login", bool(QA and QA2), f"qa={QA} qa2={QA2}")
sdk = sh("shell", "getprop", "ro.build.version.sdk").stdout.decode().strip()
nums["sdk"] = sdk
m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])
nums["screen"] = [W, H]
rec("device", True, f"API {sdk} · {W}x{H}")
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

# ===== ١) الشات: نضغط مربع الكتابة فعليًا ونكتب =====
if QA2:
    go(f"chat/{QA2}", 14); time.sleep(3)
    if not (find("اكتب ونستك") or find("رسالة")):
        go(f"chat/{QA2}", 10); time.sleep(4)
time.sleep(2); shot("01-chat")
rec("chat-open", "اكتب ونستك" in text() or "محادثة" in text(), text()[:120].replace("\n", " "))
save()

# نسجّل مكان المربع قبل الكيبورد (مرجع)
pre = next((x for x in nodes() if "EditText" in (x.get("class") or "")), None)
nums["chat_edit_before"] = bounds(pre) if pre is not None else None
tap_f(0.45, 0.93); time.sleep(5)
c = measure("chat"); nums["chat"] = c
shot("02-chat-kb")
rec("chat-input-above-keyboard", c.get("verdict") == "above",
    f"API{sdk} kb_top={c.get('kb_top')} edit_bottom={c.get('edit_bottom')} gap={c.get('gap')} shown={c.get('kb_shown')}")
save()

body = "kb" + str(int(time.time()) % 100000)
sh("shell", "input", "text", body); time.sleep(2); shot("03-chat-typed")
t2 = text()
rec("chat-typing-works", body in t2, f"text={body} visible={body in t2}")
save()
sh("shell", "input", "keyevent", "4"); time.sleep(3); shot("04-chat-kb-closed")
rec("chat-kb-closes", not kb_shown(), "back closes keyboard")
save()

# ===== ٢) رد الستوري =====
try:
    go("stories", 12); time.sleep(4); shot("05-stories")
    nums["stories_text"] = text()[:300]
    bub = find("wanas.qa")
    if bub is None:
        cand = [n for n in nodes() if bounds(n) and bounds(n)[1] < H * 0.5 and (bounds(n)[3] - bounds(n)[1]) > 90 and (bounds(n)[2] - bounds(n)[0]) > 90]
        bub = cand[0] if cand else None
    if bub is not None:
        tap_node(bub)
    else:
        tap_f(0.25, 0.22)
    time.sleep(6); shot("06-story-open")
    nums["story_text"] = text()[:300]
    pre = next((x for x in nodes() if "EditText" in (x.get("class") or "")), None)
    if pre is None:
        rb = find("ابعت رد") or find("رد في الونسة") or find("رد")
        if rb is not None: tap_node(rb); time.sleep(4)
    pre = next((x for x in nodes() if "EditText" in (x.get("class") or "")), None)
    nums["story_edit_before"] = bounds(pre) if pre is not None else None
    if pre is not None:
        l, t, r, b = bounds(pre); tap_f((l + r) / 2.0 / W, (t + b) / 2.0 / H)
    else:
        tap_f(0.35, 0.955)
    time.sleep(5); shot("07-story-kb")
    s = measure("story"); nums["story"] = s
    rec("story-reply-above-keyboard", s.get("verdict") == "above",
        f"API{sdk} kb_top={s.get('kb_top')} edit_bottom={s.get('edit_bottom')} gap={s.get('gap')} shown={s.get('kb_shown')}")
except Exception as e:
    rec("story-reply-above-keyboard", False, "exception: " + str(e)[:150])
save()

print("\n".join(res))
print(json.dumps(nums, ensure_ascii=False))
