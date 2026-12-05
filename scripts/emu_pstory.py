#!/usr/bin/env python3
"""قصة على صورة الملف والغلاف: دوسة على الصورة/الغلاف تفتح الستوري لو فيه قصة،
ومن غير قصة الضغط بيروح لمنتقي الصور. بنجرّبها على ملفي وملف شخص تاني."""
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


def shot(n): open(f"{OUT}/p-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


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
def save(): open(f"{OUT}/results_ps.txt", "w").write("\n".join(res) + "\n")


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


def viewer_open():
    t = text()
    return ("خلصت الستوري" in t) or ("إغلاق" in t and "ستوري" in t) or ("مشاركة القصة" in t)


tok1 = token("wanas.qa@mailinator.com", QA_PW); tok2 = token("wanas.qa2@mailinator.com", QA2_PW)
QA, QA2 = _sub(tok1 or ""), _sub(tok2 or "")
rec("rest-login", bool(QA and QA2), f"qa={QA} qa2={QA2}")
if not (QA and QA2):
    save(); print("\n".join(res)); raise SystemExit
m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])
sdk = sh("shell", "getprop", "ro.build.version.sdk").stdout.decode().strip()
save()


def boot_ready():
    t = text()
    return ("دخول" in t) or ("الرئيسية" in t) or ("الونسة" in t) or ("قرأت وموافق" in t)


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.9)


sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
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

# قصة شغالة لحساب QA عشان الاختبار يبقى مستقل
st, srow = http("POST", SB + "/rest/v1/stories", {
    "user_id": QA, "media_url": "seed/story-agent.jpg", "media_type": "image",
    "caption": "قصة اختبار الملف", "audience": "public",
    "expires_at": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime(time.time() + 86400)),
}, tok1, {"Prefer": "return=representation"})
sid = srow[0]["id"] if isinstance(srow, list) and srow else None
rec("story-seeded", bool(sid), f"http {st} id={sid}")
save()

# ملفي أنا
go("profile", 12); time.sleep(3)
shot("01-profile")
mine = next((n for n in nodes() if "القصة" in (n.get("content-desc") or "")), None)
rec("profile-ring-visible", bool(mine), "avatar carries the story label" if mine else "no story label on avatar")
if mine:
    tap_node(mine); time.sleep(6); shot("02-my-story")
    rec("profile-avatar-opens-story", viewer_open(), text()[:120])
    save()
    b = exact("إغلاق") or exact("خلصت الستوري")
    if b:
        tap_node(b); time.sleep(3)
else:
    rec("profile-avatar-opens-story", False, "could not tap the avatar")
save()

# ملف شخص تاني عنده قصة (QA2)
st2, srow2 = http("POST", SB + "/rest/v1/stories", {
    "user_id": QA2, "media_url": "seed/story-agent.jpg", "media_type": "image",
    "caption": "قصة اختبار تانية", "audience": "public",
    "expires_at": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime(time.time() + 86400)),
}, tok2, {"Prefer": "return=representation"})
sid2 = srow2[0]["id"] if isinstance(srow2, list) and srow2 else None
rec("story-seeded-other", bool(sid2), f"http {st2} id={sid2}")
go(f"user/{QA2}", 12); time.sleep(3)
shot("03-other-profile")
other = next((n for n in nodes() if "القصة" in (n.get("content-desc") or "")), None)
rec("other-ring-visible", bool(other), "avatar carries the story label" if other else "no story label")
if not other:
    # مفيش ليبل: ندوس على الصورة نفسها بمكانها (فوق يمين) ونشوف الستوري هتفتح ولا لأ
    tap_f(0.85, 0.215); time.sleep(5); shot("03b-other-story")
    rec("other-avatar-opens-story", viewer_open(), text()[:120])
else:
    tap_node(other); time.sleep(6); shot("04-other-story")
    rec("other-avatar-opens-story", viewer_open(), text()[:120])
save()

open(f"{OUT}/results_ps.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
