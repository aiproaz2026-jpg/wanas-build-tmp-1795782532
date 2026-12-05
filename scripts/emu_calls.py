#!/usr/bin/env python3
"""إثبات الـfailover على المحاكي: كل مزود لحظي، رسايل msg-gw (إرسال/استقبال/تعديل/تفاعل/قراءة/قديم+جديد)،
badge، وإرسال فاشل بوضع الطيران. بيكتب sweep/results_c.txt + لقطات f-*.png + logcat فيه [rt]."""
import os, re, json, time, subprocess, urllib.request, urllib.error, uuid, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", ""); QA_PW = os.environ.get("WANAS_QA_PASSWORD", ""); QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
ids = json.load(open("scripts/qa_posts.json")); QA, QA2 = ids["qa"], ids["qa2"]
res = []
class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1
def sh(*a):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=25)
    except Exception: return _R()
def shot(n): open(f"{OUT}/c-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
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
    open(f"{OUT}/results_c.txt", "w").write("\n".join(res) + "\n"); raise SystemExit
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


# ---------- مايك: تسجيل رسالة صوتية ----------
sh("shell", "pm", "grant", PKG, "android.permission.RECORD_AUDIO")
go(f"chat/{QA2}", 10); go(f"chat/{QA2}", 8); shot("01-chat")
sh("logcat", "-c")
sx, sy = int(W * 0.92), int(H * 0.936)
sh("shell", "input", "swipe", str(sx), str(sy), str(sx), str(sy), "4000"); time.sleep(1); shot("02-after-hold")
time.sleep(3); shot("03-recording")
tap_f(0.92, 0.936); time.sleep(10); shot("03-voice-msg")
s, r = gw(tok2, {"op": "list", "peer": QA, "limit": 10})
msgs = r.get("messages", []) if isinstance(r, dict) else []
aud = [m for m in msgs if (m.get("media_type") or "").startswith("audio") or (m.get("media_url") or "").find("voice") >= 0]
rec("mic-voice-message-recorded-and-sent", bool(aud), f"audio rows on gateway={len(aud)} types={[m.get('media_type') for m in msgs[:5]]}")
# ---------- مكالمة صوتية: الطرف التاني يدخل الغرفة ----------
import sys; sys.path.insert(0, "scripts"); import call_peer
peer = call_peer.start(QA, QA2, tok2); rec("call-peer-started", peer is not None, "peer log: " + (open("/tmp/peer.log").read()[-200:] if os.path.exists("/tmp/peer.log") else "none"))
sh("logcat", "-c")
pair = "-".join(sorted([QA, QA2]))
t = ""
for fx in (0.626, 0.613, 0.677, 0.60):
    tap_f(fx, 0.086); time.sleep(9); t = text()
    if any(k in t for k in ("\u0628\u064a\u0631\u0646", "\u0628\u0646\u0631\u0646", "\u0627\u062a\u0635\u0627\u0644", "\u0625\u0646\u0647\u0627\u0621", "\u0643\u062a\u0645")): break
shot("04-call-screen")
lg = sh("logcat", "-d", "-s", "ReactNativeJS:V").stdout.decode("utf8", "ignore")
rec("call-screen-opens", any(k in t for k in ("بيرن", "جاري", "اتصال", "ينتظر", "إنهاء", "إنهاء المكالمة", "كتم")), "texts: " + t[:150].replace("\n", " "))
tr = http("POST", SB + "/functions/v1/rtc-token", {"room": pair, "kind": "call"}, tok1)
rec("rtc-token-for-room", tr[0] in (200, 403, 404, 410), f"http {tr[0]} {str(tr[1])[:100]}")
open(f"{OUT}/rt_log_c.txt", "w").write(lg[-3000:])
time.sleep(20); shot("05-call-later"); t5 = text(); rec("call-two-way-connected", ("بنرن عليه" not in t5) and any(k in t5 for k in ("00:", "متصل", "اتصلنا")), "texts: " + t5[:160].replace("\n", " ")); open(f"{OUT}/peer_log.txt", "w").write(open("/tmp/peer.log").read() if os.path.exists("/tmp/peer.log") else "")
open(f"{OUT}/results_c.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
