#!/usr/bin/env python3
"""الأربعة اللي عبدالله طلبها على المسار الحقيقي:
1) العلامات: رسالة عبر msg-gw، والطرف التاني يعمل receipts → العلامة تتحول «اتقرأت» أزرق فورًا.
2) «بيكتب»: إشارة rt-publish من الطرف التاني → تظهر على الشاشة.
3) الريأكشن اللحظي: الطرف التاني يحدّث reaction عبر msg-gw ويبعت إشارة → الريأكشن يظهر من غير تحديث.
4) إشعار والتطبيق مقفول: رسالة عبر msg-gw → push_dispatch → FCM → إشعار في شريط الإشعارات/شاشة القفل.
"""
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


def shot(n): open(f"{OUT}/f4-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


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
def save(): open(f"{OUT}/results_f4.txt", "w").write("\n".join(res) + "\n")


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


def gw(tok, body):
    return http("POST", SB + "/functions/v1/msg-gw", body, tok)


def tick_label():
    found = [ (n.get("content-desc") or "").strip() for n in nodes() if (n.get("content-desc") or "").strip().startswith("حالة الرسالة") ]
    return found[-1] if found else None


tok1 = token("wanas.qa@mailinator.com", QA_PW); tok2 = token("wanas.qa2@mailinator.com", QA2_PW)
QA, QA2 = _sub(tok1 or ""), _sub(tok2 or "")
rec("rest-login", bool(QA and QA2), f"qa={QA} qa2={QA2}")
if not (QA and QA2):
    save(); print("\n".join(res)); raise SystemExit
m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])
sdk = sh("shell", "getprop", "ro.build.version.sdk").stdout.decode().strip()
save()


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.9)


sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
try: sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
except Exception: pass
def boot_ready():
    t = text()
    return ("دخول" in t) or ("الرئيسية" in t) or ("الونسة" in t) or ("قرأت وموافق" in t)

sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(40)
_ready = False
for _i in range(8):
    if boot_ready(): _ready = True; break
    time.sleep(15)
if not _ready:
    # أول إقلاع بعد التنزيل ساعات بيطلع أبيض (الـJS بيتقتل) — إعادة فتح زي المستخدم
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

# إذن الإشعارات (أندرويد 13+) — زي ما المستخدم بيدوس «اسمح»
try: sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
except Exception: pass
time.sleep(1)

# فتح الشات مع QA2
go(f"chat/{QA2}", 14); time.sleep(3)
if not any("EditText" in (n.get("class") or "") for n in nodes()):
    go(f"chat/{QA2}", 12); time.sleep(4)
opened = any("EditText" in (n.get("class") or "") for n in nodes())
rec("chat-open", opened, "API " + sdk)
shot("00-chat")
save()
if not opened:
    print("\n".join(res)); raise SystemExit

# ---------- 1) العلامات عبر المسار الحقيقي (msg-gw) ----------
body = "fix4 tick " + str(int(time.time()) % 100000)
st, srow = gw(tok1, {"op": "send", "to": QA2, "body": body})
mid = (srow.get("message") or {}).get("id") if isinstance(srow, dict) else None
time.sleep(6); shot("01-sent")
t1 = tick_label()
rec("tick-1-sent", bool(mid) and "اتبعتت" in (t1 or ""), f"http {st} label={t1}")
save()

iso = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())
st2, _ = gw(tok2, {"op": "receipts", "peer": QA, "delivered_upto": iso})
time.sleep(6); shot("02-delivered")
t2 = tick_label()
rec("tick-2-delivered", bool(mid) and "اتسلمت" in (t2 or ""), f"http {st2} label={t2}")
save()

iso = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())
st3, _ = gw(tok2, {"op": "receipts", "peer": QA, "read_upto": iso})
time.sleep(7); shot("03-read")
t3 = tick_label()
rec("tick-3-read-blue", bool(mid) and "اتقرأت" in (t3 or ""), f"http {st3} label={t3} (6s after the peer read, no manual refresh)")
save()

# ---------- 2) «بيكتب» ----------
# المستخدم الحقيقي بيبعت الإشارة وهو بيكتب كل شوية، والتطبيق بيشيلها بعد 4 ثواني سكوت -
# فبنبعت 3 إشارات كل 2.5 ثانية وبنقيس بينهم (زي الكتابة الفعلية).
seen_typing = False
st4 = 0
for _i in range(3):
    st4, _ = http("POST", SB + "/functions/v1/rt-publish", {"t": "typing", "to": [QA], "on": True}, tok2)
    time.sleep(2.5)
    if "يكتب" in text():
        seen_typing = True
        break
shot("04-typing-on")
rec("typing-shown", seen_typing, f"http {st4} shown={seen_typing} (3 signals, 2.5s apart)")
save()
st5, _ = http("POST", SB + "/functions/v1/rt-publish", {"t": "typing", "to": [QA], "on": False}, tok2)
time.sleep(5); shot("05-typing-off")
toff = text()
rec("typing-hidden", "يكتب" not in toff, f"http {st5}")
save()

# ---------- 3) الريأكشن اللحظي ----------
pbody = "fix4 react " + str(int(time.time()) % 100000)
st6, prow = gw(tok2, {"op": "send", "to": QA, "body": pbody})
pmid = (prow.get("message") or {}).get("id") if isinstance(prow, dict) else None
time.sleep(7); shot("06-peer-message")
seen_msg = pbody in text()
rec("peer-message-arrived", bool(pmid) and seen_msg, f"http {st6} mid={pmid}")
st7, _ = gw(tok2, {"op": "update", "peer": QA, "id": pmid, "patch": {"reaction": "❤️"}}) if pmid else (0, "")
st8, _ = http("POST", SB + "/rest/v1/rpc/dm_rt_signal", {"p_peer": QA, "p_id": pmid}, tok2) if pmid else (0, "")
heart = False; waited = 0
for _i in range(12):
    time.sleep(2); waited += 2
    rtxt = text()
    if ("❤" in rtxt) or ("تفاعل" in rtxt):
        heart = True
        break
shot("07-reaction-live")
rec("reaction-live", heart, f"update {st7} signal {st8} heart_on_screen={heart} after={waited}s")
save()

# ---------- 4) إشعار والتطبيق مقفول ----------
stt, trows = http("GET", SB + "/rest/v1/push_tokens?select=token&token=like.fcm:*", tok=tok1)
has_fcm = isinstance(trows, list) and len(trows) > 0
rec("device-fcm-token", has_fcm, f"tokens={len(trows) if isinstance(trows, list) else trows}")
save()

sh("shell", "input", "keyevent", "3"); time.sleep(2)      # خروج للهوم
sh("shell", "am", "kill", PKG); time.sleep(2)             # قتل العملية زي ما المستخدم بيقفل التطبيق
sh("shell", "input", "keyevent", "223"); time.sleep(1)    # شاشة مقفولة
pbody2 = "push fix4 " + str(int(time.time()) % 100000)
st9, _ = gw(tok2, {"op": "send", "to": QA, "body": pbody2})
posted = ""
for i in range(18):
    time.sleep(10)
    d = sh("shell", "dumpsys", "notification", "--noredact").stdout.decode("utf8", "ignore")
    if PKG in d and ("ونس" in d or pbody2 in d):
        posted = "dumpsys"; break
sh("shell", "input", "keyevent", "224"); time.sleep(2)    # صحي الشاشة (شاشة القفل)
shot("08-lockscreen")
sh("shell", "cmd", "statusbar", "expand-notifications"); time.sleep(2)
sh("exec-out", "screencap", "-p") and None
shot("09-shade")
shade = text()
found = posted or ("ونس" in shade or pbody2 in shade)
rec("push-closed-app", bool(found), f"send_http {st9} via={posted or ('shade' if found else 'none')} body={pbody2}")
save()
sh("shell", "cmd", "statusbar", "collapse")
sh("shell", "input", "keyevent", "26")

open(f"{OUT}/results_f4.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
