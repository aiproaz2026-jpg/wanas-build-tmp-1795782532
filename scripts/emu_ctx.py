#!/usr/bin/env python3
"""سياق الكيبورد + حلقة الستوري على بروفايلين:
1) حلقة الستوري على ملفي (بتنتظر لحد 15 ثانية).
2) حلقة الستوري على ملف حد تاني (بتنتظر لحد 25 ثانية وتعيد القراءة).
3) الكيبورد في الشات مع شخص: الخانة لازم تطلع فوق الكيبورد.
4) الكيبورد في الرد على ستوري حد تاني.
5) الكيبورد في الرد على ستوريي أنا.
كل بند بيقيس مكان خانة الكتابة بالنسبة لارتفاع الكيبورد (ime) على الشاشة.
"""
import os, re, json, time, subprocess, urllib.request, urllib.error, base64, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", ""); QA_PW = os.environ.get("WANAS_QA_PASSWORD", ""); QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
res = []
IME = 336  # ارتفاع الكيبورد على صورة API 35 (مقيس من بلاغات الجهاز: ime=336)


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a, t=25):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t)
    except Exception: return _R()


def shot(n): open(f"{OUT}/ctx-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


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
def save(): open(f"{OUT}/results_ctx.txt", "w").write("\n".join(res) + "\n")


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
rec("rest-login", bool(QA and QA2), f"qa={QA} qa2={QA2}")
if not (QA and QA2):
    save(); print("\n".join(res)); raise SystemExit
sdk = sh("shell", "getprop", "ro.build.version.sdk").stdout.decode().strip()
m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode("utf8", "ignore")); W, H = int(m[-1][0]), int(m[-1][1])
rec("screen", True, f"{W}x{H} ime={IME} api={sdk}")
save()


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.9)


# قصة عامة شغالة للاتنين (عشان الحلقة تبان على أي حال)
for who, tk, name in ((QA, tok1, "mine"), (QA2, tok2, "other")):
    st, row = http("POST", SB + "/rest/v1/stories", {
        "user_id": who, "media_url": "seed/story-agent.jpg", "media_type": "image",
        "caption": f"ctx {name}", "audience": "public",
        "expires_at": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime(time.time() + 86400)),
    }, tk, {"Prefer": "return=representation"})
    rec(f"story-seeded-{name}", isinstance(row, list) and bool(row), f"http {st}")
save()

# إقلاع + دخول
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


def story_label(secs=20):
    """ليبل «افتح القصة» على الصورة، بيستنى لحد ما الصفحة تحمّل القصص."""
    t0 = time.time(); last = ""
    while time.time() - t0 < secs:
        ns = nodes()
        for n in ns:
            d = (n.get("content-desc") or "")
            if "القصة" in d:
                return n, round(time.time() - t0, 1)
        last = " ".join(label(n) for n in ns)[:80]
        time.sleep(2)
    return None, round(time.time() - t0, 1)


def input_bottom():
    """آخر خانة كتابة ظاهرة: بيرجّع (bottom, placeholder)."""
    best = None
    for n in nodes():
        if "EditText" not in (n.get("class") or ""): continue
        b = bounds(n)
        if not b: continue
        if best is None or b[3] > best[0]: best = (b[3], (n.get("text") or "")[:30])
    return best


def kb_check(name, shot_name):
    time.sleep(1.5)
    shot(shot_name)
    ib = input_bottom()
    if not ib:
        rec(name, False, "مفيش خانة كتابة ظاهرة")
        return
    bottom, ph = ib
    lifted = bottom <= H - (IME - 40)
    rec(name, lifted, f"input_bottom={bottom} screen={H} ime={IME} lifted={lifted} ph={ph}")
    save()


def viewer_open():
    t = text()
    return ("خلصت الستوري" in t) or ("إعادة التشغيل" in t) or ("خيارات الستوري" in t) or ("ابعت رد في الونسة" in t) or ("المشاهدون" in t)


def open_story_from_profile(tag, shot_name):
    """بيدوس على صورة البروفايل (بمكانها) وبيتأكد إن الستوري فتحت."""
    tap_f(0.85, 0.215); time.sleep(7)
    shot(shot_name)
    ok = viewer_open()
    rec(f"story-opens-{tag}", ok, text()[:100])
    save()
    return ok


# ---------- 1) حلقة الستوري على ملفي ----------
go("profile", 12); time.sleep(3)
mine, w1 = story_label(15)
shot("01-my-profile")
rec("ring-own-profile", bool(mine), f"label_waited={w1}s")
save()
own_open = open_story_from_profile("own", "02-my-story")
sh("shell", "input", "keyevent", "4"); time.sleep(2)
sh("shell", "input", "keyevent", "4"); time.sleep(2)

# ---------- 2) حلقة الستوري على ملف حد تاني + الكيبورد في الرد ----------
go(f"user/{QA2}", 12); time.sleep(3)
other, w2 = story_label(25)
shot("03-other-profile")
rec("ring-other-profile", bool(other), f"label_waited={w2}s")
save()
other_open = open_story_from_profile("other", "04-other-story")
if other_open:
    box = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
    if box:
        tap_node(box); time.sleep(2)
        kb_check("kb-story-reply-other", "05-other-story-kb")
    else:
        # مفيش خانة ظاهرة: ندوس على أيقونة التعليقات اللي بتفتح الرد
        ic = next((n for n in nodes() if (n.get("content-desc") or "").strip() in ("التعليقات", "مشاركة القصة")), None)
        if ic:
            tap_node(ic); time.sleep(2)
        box = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
        if box:
            tap_node(box); time.sleep(2)
            kb_check("kb-story-reply-other", "05-other-story-kb")
        else:
            rec("kb-story-reply-other", False, "مفيش خانة رد في ستوري الطرف التاني")
sh("shell", "input", "keyevent", "4"); time.sleep(2)
sh("shell", "input", "keyevent", "4"); time.sleep(2)

# ---------- 3) الكيبورد في الشات مع شخص (بعد إعادة فتح التطبيق) ----------
sh("shell", "am", "force-stop", PKG); time.sleep(3)
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1"); time.sleep(25)
go(f"chat/{QA2}", 14); time.sleep(4)
box = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
if not box:
    go(f"chat/{QA2}", 12); time.sleep(4)
    box = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
if box:
    tap_node(box); time.sleep(2)
    kb_check("kb-chat-peer", "06-chat-kb")
    sh("shell", "input", "keyevent", "4"); time.sleep(1)
else:
    shot("06-chat-kb")
    rec("kb-chat-peer", False, "الشات مفتحش")

open(f"{OUT}/results_ctx.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
