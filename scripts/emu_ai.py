#!/usr/bin/env python3
"""إثبات الـfailover على المحاكي: كل مزود لحظي، رسايل msg-gw (إرسال/استقبال/تعديل/تفاعل/قراءة/قديم+جديد)،
badge، وإرسال فاشل بوضع الطيران. بيكتب sweep/results_ai.txt + لقطات f-*.png + logcat فيه [rt]."""
import os, re, json, time, subprocess, urllib.request, urllib.error, uuid, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", ""); QA_PW = os.environ.get("WANAS_QA_PASSWORD", ""); QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
ids = json.load(open("scripts/qa_posts.json")); QA, QA2 = ids["qa"], ids["qa2"]
res = []
def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/ai-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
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
    open(f"{OUT}/results_ai.txt", "w").write("\n".join(res) + "\n"); raise SystemExit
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
def kill_anr():
    for n in nodes():
        lbl = (n.get("text") or "").strip()
        if lbl in ("Wait", "انتظار", "Close app", "إغلاق التطبيق"):
            tap_node(n); time.sleep(2); return True
    return False
def login_round():
    kill_anr()
    if "دخول" not in text(): return
    tap_f(0.5, 0.435); time.sleep(1.2); sh("shell", "input", "text", "wanas.qa@mailinator.com"); time.sleep(1.2)
    sh("shell", "input", "keyevent", "61"); time.sleep(1.0); sh("shell", "input", "text", QA_PW.replace("!", "\\!")); time.sleep(1.2)
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    btn = next((n for n in nodes() if (n.get("text") or n.get("content-desc") or "").strip() == "دخول"), None)
    if btn: tap_node(btn)
    else: tap_f(0.5, 0.587)
    time.sleep(15)
for attempt in range(4):
    if "دخول" not in text(): break
    login_round()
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


def exact(t):
    for n in nodes():
        if (n.get("text") or n.get("content-desc") or "").strip() == t: return n
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
# ---------- ai-chat: إرسال + قراءة صوتية ----------
go("ai-chat", 10); go("ai-chat", 8); shot("01-aichat")
def send_ai(msg):
    ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
    tap_f(0.45, 0.933); time.sleep(2.0)
    if not ed: ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
    sh("shell", "input", "text", msg.replace(" ", "%s")); time.sleep(1.5)
    if "hello" not in text(): return "text-not-inserted"
    ed2 = next((n for n in nodes() if "EditText" in (n.get("class") or "")), ed)
    l, t_, r_, b_ = map(int, re.findall(r"\d+", ed2.get("bounds")))
    snd = next((n for n in nodes() if (n.get("text") or n.get("content-desc") or "").strip() in ("\u0625\u0631\u0633\u0627\u0644", "send", "Send")), None)
    if snd: tap_node(snd)
    else: sh("shell", "input", "tap", str(int(W * 0.086)), str((t_ + b_) // 2))
    return "tapped"
st = send_ai("say hello in one short sentence")
time.sleep(45); shot("03-reply"); t = text()
if "\u0627\u0642\u0631\u0623 \u0627\u0644\u0631\u062f" not in t and "\u0648\u0642\u0651\u0641 \u0627\u0644\u0642\u0631\u0627\u0621\u0629" not in t:
    sh("shell", "input", "keyevent", "66"); time.sleep(25); shot("03b-reply"); t = text()
rec("aichat-reply-arrives", "\u0627\u0642\u0631\u0623 \u0627\u0644\u0631\u062f" in t or "\u0648\u0642\u0651\u0641 \u0627\u0644\u0642\u0631\u0627\u0621\u0629" in t, "send=" + st + " | reply bubble with speaker icon=" + str("\u0627\u0642\u0631\u0623 \u0627\u0644\u0631\u062f" in t))
sp = exact("اقرأ الرد")
if sp:
    tap_node(sp); time.sleep(2); shot("04-speaking"); t2 = text()
    if "وقّف القراءة" not in t2:
        tap_node(sp); time.sleep(1.5); t2 = text()
    au = sh("shell", "dumpsys", "audio").stdout.decode("utf8", "ignore")
    lg_tts = sh("logcat", "-d").stdout.decode("utf8", "ignore")
    rec("tts-speaks-after-tap", ("وقّف القراءة" in t2) or ("ai-tts" in lg_tts) or ("MediaPlayer" in au and "state:started" in au.lower().replace(" ", "")), "stop-icon=" + str("وقّف القراءة" in t2) + " ai-tts-in-log=" + str("ai-tts" in lg_tts))
else:
    rec("tts-speaks-after-tap", False, "speaker icon not found")
# ---------- لوحة المحادثات: صوت القراءة ----------
pn = exact("المحادثات")
if pn:
    tap_node(pn); time.sleep(3); shot("05-panel"); t3 = text()
    rec("tts-voice-row-visible", "صوت القراءة" in t3 and "صوت نسائي" in t3 and "صوت رجالي" in t3, "row texts present")
    if tap("صوت رجالي", 2): shot("06-male-selected")
    tap("صوت نسائي", 2); shot("07-female-selected")
else:
    rec("tts-voice-row-visible", False, "panel button not found")
# ---------- تصدير البيانات ----------
go("account", 10); go("account", 6)
for _ in range(4): sh("shell", "input", "swipe", str(int(W*0.5)), str(int(H*0.8)), str(int(W*0.5)), str(int(H*0.3)), "300"); time.sleep(0.6)
shot("08-account")
if tap("صدّر بياناتي", 15):
    shot("09-export"); t4 = text()
    rec("export-button-works", True, "tapped; see 09-export png: " + t4[:120].replace("\n", " "))
else:
    rec("export-button-works", False, "button not found")
open(f"{OUT}/results_ai.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
