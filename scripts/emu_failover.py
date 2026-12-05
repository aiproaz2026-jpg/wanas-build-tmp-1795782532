#!/usr/bin/env python3
"""إثبات الـfailover على المحاكي: كل مزود لحظي، رسايل msg-gw (إرسال/استقبال/تعديل/تفاعل/قراءة/قديم+جديد)،
badge، وإرسال فاشل بوضع الطيران. بيكتب sweep/results_f.txt + لقطات f-*.png + logcat فيه [rt]."""
import os, re, json, time, subprocess, urllib.request, urllib.error, uuid, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", ""); QA_PW = os.environ.get("WANAS_QA_PASSWORD", ""); QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
ids = json.load(open("scripts/qa_posts.json")); QA, QA2 = ids["qa"], ids["qa2"]
res = []
def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/f-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def nodes():
    for _ in range(6):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK: sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(2)
    return []
def label(n): return (n.get("text") or "") + " " + (n.get("content-desc") or "")
def text(): return " ".join(label(n) for n in nodes())
def find(t):
    for n in nodes():
        if t in label(n): return n
def tap_node(n):
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds"))); sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def tap(t, wait=1.5):
    n = find(t)
    if not n: return False
    tap_node(n); time.sleep(wait); return True
def go(route, wait=7):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG); time.sleep(wait)
def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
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
tok1 = token("wanas.qa@mailinator.com", QA_PW); tok2 = token("wanas.qa2@mailinator.com", QA2_PW)
import base64
def _sub(t):
    try: return json.loads(base64.urlsafe_b64decode(t.split(".")[1] + "==")).get("sub")
    except Exception: return None
if tok1 and tok2: QA, QA2 = _sub(tok1), _sub(tok2)
rec("rest-login", bool(tok1 and tok2 and QA and QA2), f"qa={QA} qa2={QA2}")
if not (tok1 and tok2):
    open(f"{OUT}/results_f.txt", "w").write("\n".join(res) + "\n"); raise SystemExit
def gw(tok, body):
    for i in range(3):
        s, r = http("POST", SB + "/functions/v1/msg-gw", body, tok)
        if s == 200: return s, r
        time.sleep(3)
    print("gw fail", body.get("op"), s, str(r)[:200], flush=True)
    return s, r
def log_rt(): return sh("logcat", "-d", "-s", "ReactNativeJS:V").stdout.decode("utf8", "ignore")

m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])
def tap_f(fx, fy): sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)
sh("shell", "settings", "put", "global", "hide_error_dialogs", "1"); sh("shell", "pm", "disable-user", "--user", "0", "com.google.android.apps.nexuslauncher") if False else None; sh("shell", "pm", "clear", PKG); time.sleep(2); go("", 25); sh("shell", "am", "force-stop", PKG); time.sleep(3); go("", 20)
for attempt in range(3):
    if "دخول" not in text(): break
    tap_f(0.5, 0.435); sh("shell", "input", "text", "wanas.qa@mailinator.com")
    sh("shell", "input", "keyevent", "61"); time.sleep(0.8); sh("shell", "input", "text", QA_PW.replace("!", "\\!"))
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    btn = next((n for n in nodes() if (n.get("text") or n.get("content-desc") or "").strip() == "دخول"), None)
    if btn: tap_node(btn)
    else: tap_f(0.5, 0.587)
    time.sleep(15)
for _ in range(2):
    for _i in range(6): sh("shell", "input", "swipe", str(int(W*0.5)), str(int(H*0.8)), str(int(W*0.5)), str(int(H*0.2)), "250"); time.sleep(0.5)
    if "قرأت وموافق" in text(): tap_f(0.5, 0.852); time.sleep(4)
time.sleep(10); shot("00-home")
_t = text(); rec("ui-login", "دخول" not in _t and "الرئيسية" in _t, "logged in: home tab visible")

# ---------- A) كل مزود لحظي: اتصال + استقبال حدث من QA2 ----------
for P in ["cf", "sb2", "pusher", "pubnub", "apinator"]:
    sh("logcat", "-c")
    go(f"rtforce/{P}", 4); time.sleep(14)
    up = f"[rt] up {P}" in log_rt()
    rec(f"rt-{P}-connected", up, "logcat: rt up" if up else "NOT connected (see logcat)")
    go(f"chat/{QA2}", 8)
    s, r = http("POST", SB + "/functions/v1/rt-publish", {"t": "typing", "to": [QA], "on": True}, tok2)
    tg = (r.get("res") or [{}])[0].get("targets") if isinstance(r, dict) else None; print("targets", P, tg, flush=True)
    time.sleep(6); shot(f"rt-{P}-typing")
    ev = f"[rt] event {P} typing" in log_rt()
    rec(f"rt-{P}-receives-event", ev, f"publish http {s} targets={tg}; " + ("event seen in app log" if ev else "no event in app log") + "; typing-ui=" + str("يكتب الآن" in text()))
    http("POST", SB + "/functions/v1/rt-publish", {"t": "typing", "to": [QA], "on": False}, tok2)
go("rtforce/auto", 4); time.sleep(10)

# ---------- B) رسايل عبر msg-gw ----------
go(f"chat/{QA2}", 10); shot("10-chat-open")
body = "gw وارد " + str(int(time.time()) % 100000)
s, r = gw(tok2, {"op": "send", "to": QA, "client_id": str(uuid.uuid4()), "body": body})
mid = (r.get("message") or {}).get("id") if isinstance(r, dict) else None
time.sleep(8); shot("11-incoming"); t = text()
rec("dm-incoming-live", bool(mid) and body in t, f"send http {s} held={r.get('held') if isinstance(r, dict) else r}")
# تعديل من QA2
body2 = body + " معدّلة"
s, r = gw(tok2, {"op": "update", "id": mid, "peer": QA, "patch": {"body": body2}})
time.sleep(8); shot("12-edited"); t = text()
rec("dm-edit-live", body2 in t, f"update http {s}")
# تفاعل من QA2 على رسالة
s, r = gw(tok2, {"op": "update", "id": mid, "peer": QA, "patch": {"reaction": "❤"}})
time.sleep(8); shot("13-reaction")
rec("dm-reaction-live", "❤" in text(), f"update http {s} (check f-13 png)")
# إرسال من التطبيق
ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
out_body = "from app " + str(int(time.time()) % 100000)
tap_f(0.45, 0.936); time.sleep(1); sh("shell", "input", "text", out_body.replace(" ", "%s")); time.sleep(1); shot("14a-typed")
tap_f(0.92, 0.586); time.sleep(7)
if out_body in text() and "send" not in text(): pass
shot("14-sent")
s, r = gw(tok2, {"op": "list", "peer": QA, "limit": 30})
msgs = r.get("messages", []) if isinstance(r, dict) else []
sent_ok = any(out_body in (x.get("body") or "") for x in msgs)
rec("dm-send-from-app-reaches-gateway", sent_ok, f"list http {s}; ui shows={out_body in text()}")
# علامات القراءة
last = next((x for x in msgs if out_body in (x.get("body") or "")), None)
if last:
    now = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())
    gw(tok2, {"op": "receipts", "peer": QA, "delivered_upto": now}); time.sleep(6); shot("15-delivered")
    d1 = "اتسلمت" in text()
    gw(tok2, {"op": "receipts", "peer": QA, "read_upto": now}); time.sleep(6); shot("16-read")
    rec("dm-ticks-delivered", d1, "")
    rec("dm-ticks-read", "اتقرأت" in text(), "")
# قديم + جديد بعد إعادة التشغيل
sh("shell", "am", "force-stop", PKG); time.sleep(2); go(f"chat/{QA2}", 14); go(f"chat/{QA2}", 10); shot("17-reopen"); t = text()
rec("dm-reload-new-rows", body2 in t and out_body in t, "new gateway rows after restart")
rec("dm-reload-old-rows", "اختبار المحادثة" in t or "اختبار لحظي" in t or "ticktest" in t or "سكرول لحظي" in t, "old main rows present (from earlier QA runs) - check f-17 png")
# badge + قايمة
go("messages", 8)
ub = "badge " + str(int(time.time()) % 100000)
gw(tok2, {"op": "send", "to": QA, "client_id": str(uuid.uuid4()), "body": ub})
time.sleep(8); shot("18-list-badge")
rec("dm-list-preview-live", ub in text(), "conversation list shows new message")
# إرسال فاشل بوضع الطيران ثم رجوع النت
go(f"chat/{QA2}", 8)
ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
fb = "offline " + str(int(time.time()) % 100000)
sh("shell", "cmd", "connectivity", "airplane-mode", "enable"); time.sleep(4)
tap_f(0.45, 0.936); time.sleep(1); sh("shell", "input", "text", fb.replace(" ", "%s")); time.sleep(1); tap_f(0.92, 0.586); time.sleep(5)
shot("19-offline-send"); off_text = text()
sh("shell", "cmd", "connectivity", "airplane-mode", "disable"); time.sleep(20); shot("20-back-online")
s, r = gw(tok2, {"op": "list", "peer": QA, "limit": 30})
arrived = any(fb in (x.get("body") or "") for x in (r.get("messages", []) if isinstance(r, dict) else []))
rec("dm-offline-send-ui", fb in off_text, "message stays visible while offline - check f-19 png")
rec("dm-offline-send-delivered-after-reconnect", arrived, "arrived on gateway after reconnect" if arrived else "did NOT arrive (user must retry?) - see f-19/f-20")
open(f"{OUT}/results_f.txt", "w").write("\n".join(res) + "\n")
open(f"{OUT}/rt_log_f.txt", "w").write("\n".join(l for l in log_rt().splitlines() if "[rt]" in l))
print("\n".join(res))
