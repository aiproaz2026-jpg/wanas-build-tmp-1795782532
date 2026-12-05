#!/usr/bin/env python3
"""علامات الرسايل لحظيًا — كل علامة مربوطة بنص الرسالة نفسها (مش بآخر علامة في الشجرة).

1) «اتبعتت» فور الإرسال.
2) «اتسلمت» لما الطرف التاني يستلم (من غير ما نلمس الشاشة).
3) «اتقرأت» أزرق لما الطرف التاني يقرأ.
4) «يكتب الآن» في هيدر الشات + صورة وقت ما تظهر بالظبط.
5) الريأكشن اللحظي.
6) إشعار والتطبيق مقفول.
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


def shot(n): open(f"{OUT}/t3-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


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
def go(route, wait=10):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)


def rec(n, ok, note=""):
    res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_t3.txt", "w").write("\n".join(res) + "\n")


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


def tick_for(body):
    """العلامة اللي في نفس صف الرسالة اللي نصها = body (مش آخر علامة على الشاشة)."""
    ns = nodes()
    msg = None
    for n in ns:
        if (n.get("text") or "").strip() == body: msg = n; break
    if msg is None:
        for n in ns:
            if body in (n.get("text") or ""): msg = n; break
    mb = bounds(msg) if msg is not None else None
    cands = []
    for n in ns:
        d = (n.get("content-desc") or "").strip()
        if not d.startswith("حالة الرسالة"): continue
        b = bounds(n)
        if not b: continue
        dy = abs(((b[1] + b[3]) // 2) - ((mb[1] + mb[3]) // 2)) if mb else 9999
        cands.append((dy, d))
    if not cands: return None, (None if mb is None else "no_label")
    cands.sort(key=lambda x: x[0])
    return cands[0][1], f"dy={cands[0][0]}"


def wait_tick(body, want, secs=30):
    t0 = time.time(); last = None; note = ""
    while time.time() - t0 < secs:
        lab, note = tick_for(body)
        if lab: last = lab
        if lab and want in lab: return lab, round(time.time() - t0, 1), note
        time.sleep(1.2)
    return last, round(time.time() - t0, 1), note


tok1 = token("wanas.qa@mailinator.com", QA_PW); tok2 = token("wanas.qa2@mailinator.com", QA2_PW)
QA, QA2 = _sub(tok1 or ""), _sub(tok2 or "")
rec("rest-login", bool(QA and QA2), f"qa={QA} qa2={QA2}")
if not (QA and QA2):
    save(); print("\n".join(res)); raise SystemExit
sdk = sh("shell", "getprop", "ro.build.version.sdk").stdout.decode().strip()
m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode("utf8", "ignore")); W, H = int(m[-1][0]), int(m[-1][1])
save()


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.9)


def exact(t):
    for n in nodes():
        if (n.get("text") or n.get("content-desc") or "").strip() == t: return n


def tap_node(n):
    l, t, r, b = bounds(n)
    sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))


# أول إقلاع بعد التنزيل بيطلع أبيض ساعات (الـJS بيتقتل) — بنفتح تاني زي المستخدم ونسجّل دخول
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
try: sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
except Exception: pass
time.sleep(1)

go(f"chat/{QA2}", 14); time.sleep(3)
if not any("EditText" in (n.get("class") or "") for n in nodes()):
    go(f"chat/{QA2}", 12); time.sleep(4)
opened = any("EditText" in (n.get("class") or "") for n in nodes())
rec("chat-open", opened, "API " + sdk)
shot("00-chat")
save()
if not opened:
    print("\n".join(res)); raise SystemExit

# ---------- 1) العلامة فور الإرسال ----------
body = "t3 tick " + str(int(time.time()) % 100000)
st, srow = gw(tok1, {"op": "send", "to": QA2, "body": body})
mid = (srow.get("message") or {}).get("id") if isinstance(srow, dict) else None
lab1, dt1, nt1 = wait_tick(body, "اتبعتت", 20)
shot("01-sent")
rec("tick-sent", bool(mid) and "اتبعتت" in (lab1 or ""), f"http {st} mid={mid} label={lab1} after={dt1}s {nt1}")
save()

# ---------- 2) «اتسلمت» من غير لمس الشاشة ----------
iso = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())
st2, _ = gw(tok2, {"op": "receipts", "peer": QA, "delivered_upto": iso})
lab2, dt2, nt2 = wait_tick(body, "اتسلمت", 30)
shot("02-delivered")
rec("tick-delivered-live", "اتسلمت" in (lab2 or ""), f"http {st2} label={lab2} after={dt2}s {nt2}")
save()

# ---------- 3) «اتقرأت» أزرق ----------
iso = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())
st3, _ = gw(tok2, {"op": "receipts", "peer": QA, "read_upto": iso})
lab3, dt3, nt3 = wait_tick(body, "اتقرأت", 30)
shot("03-read")
rec("tick-read-live", "اتقرأت" in (lab3 or ""), f"http {st3} label={lab3} after={dt3}s {nt3}")
save()

# ---------- 4) «يكتب الآن» ----------
hdr0 = "غير متصل" if "غير متصل" in text() else ("متصل" if "متصل دلوقتي" in text() else "?")
seen = False; shot_at = ""
for _i in range(4):
    st4, _ = http("POST", SB + "/functions/v1/rt-publish", {"t": "typing", "to": [QA], "on": True}, tok2)
    for _j in range(5):
        time.sleep(0.7)
        if "يكتب الآن" in text():
            shot("04-typing"); seen = True; shot_at = "shot right away"; break
    if seen: break
rec("typing-shown", seen, f"http {st4} header_before={hdr0} {shot_at}")
save()
if not seen: shot("04-typing")
st5, _ = http("POST", SB + "/functions/v1/rt-publish", {"t": "typing", "to": [QA], "on": False}, tok2)
time.sleep(6)
toff = text()
shot("05-typing-off")
rec("typing-hidden", "يكتب الآن" not in toff, f"http {st5}")
save()

# ---------- 5) الريأكشن اللحظي ----------
pbody = "t3 react " + str(int(time.time()) % 100000)
st6, prow = gw(tok2, {"op": "send", "to": QA, "body": pbody})
pmid = (prow.get("message") or {}).get("id") if isinstance(prow, dict) else None
arrived = False
for _i in range(8):
    time.sleep(2)
    if pbody in text(): arrived = True; break
shot("06-peer-message")
rec("peer-message-arrived", bool(pmid) and arrived, f"http {st6} mid={pmid} on_screen={arrived}")
save()
st7, _ = gw(tok2, {"op": "update", "peer": QA, "id": pmid, "patch": {"reaction": "❤️"}}) if pmid else (0, "")
st8, _ = http("POST", SB + "/rest/v1/rpc/dm_rt_signal", {"p_peer": QA, "p_id": pmid}, tok2) if pmid else (0, "")
heart = False; waited = 0
for _i in range(12):
    time.sleep(2); waited += 2
    rtxt = text()
    if ("❤" in rtxt) or ("تفاعل" in rtxt): heart = True; break
shot("07-reaction-live")
rec("reaction-live", heart, f"update {st7} signal {st8} heart_on_screen={heart} after={waited}s")
save()

# ---------- 6) إشعار والتطبيق مقفول ----------
stt, trows = http("GET", SB + "/rest/v1/push_tokens?select=token&token=like.fcm:*", tok=tok1)
has_fcm = isinstance(trows, list) and len(trows) > 0
rec("device-fcm-token", has_fcm, f"tokens={len(trows) if isinstance(trows, list) else trows}")
save()

sh("shell", "input", "keyevent", "3"); time.sleep(2)
sh("shell", "am", "kill", PKG); time.sleep(2)
sh("shell", "input", "keyevent", "223"); time.sleep(1)
pbody2 = "push t3 " + str(int(time.time()) % 100000)
st9, _ = gw(tok2, {"op": "send", "to": QA, "body": pbody2})
posted = ""
for i in range(18):
    time.sleep(10)
    d = sh("shell", "dumpsys", "notification", "--noredact").stdout.decode("utf8", "ignore")
    if PKG in d and ("ونس" in d or pbody2 in d):
        posted = "dumpsys"; break
sh("shell", "input", "keyevent", "224"); time.sleep(2)
shot("08-lockscreen")
sh("shell", "cmd", "statusbar", "expand-notifications"); time.sleep(2)
shot("09-shade")
shade = text()
found = posted or ("ونس" in shade or pbody2 in shade)
rec("push-closed-app", bool(found), f"send_http {st9} via={posted or ('shade' if found else 'none')} body={pbody2}")
save()
sh("shell", "cmd", "statusbar", "collapse")
sh("shell", "input", "keyevent", "26")

open(f"{OUT}/results_t3.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
