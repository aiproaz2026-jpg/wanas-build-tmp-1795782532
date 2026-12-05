#!/usr/bin/env python3
"""إثبات التحديث اللحظي على المحاكي: رسالة توصل والشات مفتوح، تعليق وتفاعل على المنشور،
إشعار في القائمة من غير refresh، علامة القراءة بتتحول لعلامتين، وإشعار push والتطبيق مقفول.
بيكتب النتيجة في sweep/results_rt.txt والصور في sweep/rt-*.png"""
import os, re, json, time, base64, subprocess, urllib.request, urllib.error, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()

PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
SB = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", "")
QA_PW = os.environ.get("WANAS_QA_PASSWORD", "")
QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
res = []

def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/rt-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def nodes():
    """بيمسح الملف القديم الأول: من غير كده لو الـdump فشل بنقرا شاشة قديمة وبنحكم غلط"""
    for _ in range(6):
        try:
            with anr_guard.LOCK:
                sh("shell", "rm", "-f", "/sdcard/u.xml")
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            if "<?xml" not in x: raise ValueError("no dump")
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
def tap_node(n):
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds"))); sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
def tap(t, wait=1.5):
    n = find(t)
    if not n: return False
    tap_node(n); time.sleep(wait); return True
def go(route, wait=7):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG); time.sleep(wait)
def back(): sh("shell", "input", "keyevent", "4"); time.sleep(1)
def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " " + n + " " + note)

def penv():
    return dict(os.environ, SB_URL=SB, WANAS_ANON_KEY=ANON, WANAS_QA2_PASSWORD=QA2_PW, RT_QA=QA, RT_QA2=QA2)

def peer(mode):
    try:
        return subprocess.run(["node", "scripts/rt_peer.mjs", mode], capture_output=True, text=True, env=penv(), timeout=60).stdout
    except Exception as e:
        return "ERR " + str(e)

def http(method, url, body=None, tok=None, extra=None):
    h = {"apikey": ANON, "Content-Type": "application/json"}
    if tok: h["Authorization"] = "Bearer " + tok
    h.update(extra or {})
    d = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(url, data=d, headers=h, method=method)
    try:
        x = urllib.request.urlopen(r, timeout=40); t = x.read().decode(); return x.status, (json.loads(t) if t.strip() else {})
    except urllib.error.HTTPError as e: return e.code, e.read().decode()[:200]

def token(email, pw):
    s, r = http("POST", SB + "/auth/v1/token?grant_type=password", {"email": email, "password": pw})
    return r.get("access_token") if isinstance(r, dict) else None

def uid_of(t):
    try:
        p = t.split(".")[1]; p += "=" * (-len(p) % 4)
        return json.loads(base64.urlsafe_b64decode(p)).get("sub")
    except Exception:
        return None

tok1 = token("wanas.qa@mailinator.com", QA_PW)
tok2 = token("wanas.qa2@mailinator.com", QA2_PW)
rec("rest-login", bool(tok1 and tok2), "qa token" if tok1 else "qa token FAILED")
QA, QA2 = uid_of(tok1 or ""), uid_of(tok2 or "")
rec("rest-uid", bool(QA and QA2), "ids from the live tokens")
if not (tok1 and tok2 and QA and QA2):
    open(f"{OUT}/results_rt.txt", "w").write("\n".join(res) + "\n"); raise SystemExit

# ---------- 0) دخول على المحاكي بحساب QA (حالة نضيفة) ----------
sz = sh("shell", "wm", "size").stdout.decode("utf8", "ignore")
m = re.findall(r"(\d+)x(\d+)", sz); W, H = int(m[-1][0]), int(m[-1][1])
def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)

# مفيش pm clear: بعد المسح التطبيق بيفضل أبيض دقايق على المحاكي
# الإقلاع: زرار التطبيق وبعدها استنى من غير ما نلمس الشاشة —
# الـuiautomator كل ٥ ثواني وقت التحميل بيعطّل التطبيق، والـam start المتكرر بيدّي onNewIntent قبل ما الـJS يجهز
sh("shell", "settings", "put", "global", "auto_time_zone", "0")
sh("shell", "cmd", "time_zone_detector", "set_manual_time_zone", "Africa/Cairo")
sh("shell", "cmd", "uimode", "night", "yes")  # الوضع الليلي قبل الإقلاع: تغييره بعد الإقلاع بيعيد إنشاء الشاشة ويقتل الـJS
time.sleep(3)
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(45)
_ready = False
for _i in range(9):
    _t0 = text()
    if "دخول" in _t0 or "الرئيسية" in _t0 or "الونسة" in _t0 or "قرأت وموافق" in _t0:
        _ready = True; break
    time.sleep(20)
if not _ready:
    # محاولة تانية زي المستخدم: قفل التطبيق وفتحه تاني (أول إقلاع ساعات بيتقتل فيه الـJS ومش بيرجع)
    shot("boot-blank-1")
    sh("shell", "am", "force-stop", PKG); time.sleep(3)
    sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
    time.sleep(45)
    for _i in range(9):
        _t0 = text()
        if "دخول" in _t0 or "الرئيسية" in _t0 or "الونسة" in _t0 or "قرأت وموافق" in _t0:
            _ready = True; break
        time.sleep(20)
if not _ready:
    shot("boot-stuck")
    _lg = sh("shell", "logcat", "-d", "-t", "4000").stdout.decode("utf8", "ignore")
    _keep = [l for l in _lg.splitlines() if ("ReactNativeJS" in l or "AndroidRuntime" in l or "FATAL" in l or "ReactNative" in l or "wanas" in l.lower())]
    _act = sh("shell", "dumpsys", "activity", "activities").stdout.decode("utf8", "ignore")
    _focus = [l.strip() for l in _act.splitlines() if "mResumedActivity" in l or "topResumedActivity" in l]
    _pid = sh("shell", "pidof", PKG).stdout.decode("utf8", "ignore").strip()
    open(f"{OUT}/boot-log.txt", "w").write("pid=" + (_pid or "none") + "\nfocus=" + " | ".join(_focus) + "\n" + "\n".join(_keep[-200:]))
for attempt in range(3):
    if "دخول" not in text():
        break
    tap_f(0.5, 0.435); sh("shell", "input", "text", "wanas.qa@mailinator.com")
    sh("shell", "input", "keyevent", "61"); time.sleep(0.8)
    sh("shell", "input", "text", QA_PW.replace("!", "\\!"))
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    btn = next((n for n in nodes() if (n.get("text") or n.get("content-desc") or "").strip() == "دخول"), None)
    if btn:
        tap_node(btn)
    else:
        tap_f(0.5, 0.587)
    time.sleep(15)
shot("rt-00-after-login")
for _ in range(2):
    for _i in range(6):
        sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.8)), str(int(W * 0.5)), str(int(H * 0.2)), "250"); time.sleep(0.5)
    if "قرأت وموافق" in text():
        tap_f(0.5, 0.852); time.sleep(4)
time.sleep(12)
shot("rt-00b-home")
rec("ui-login", "دخول" not in text(), "logged in on device" if "دخول" not in text() else "STILL ON LOGIN")

# ---------- 0b) قائمة المحادثات بتتحدث لوحدها (قبل فتح الشات) ----------
go("messages", 12)
time.sleep(4)
lb_list = text()
shot("rt-list-before")
body_list = "قائمة لحظي " + str(int(time.time()) % 100000)
stl, _ = http("POST", SB + "/rest/v1/direct_messages", {"sender_id": QA2, "recipient_id": QA, "body": body_list}, tok2)
time.sleep(7)
la_list = text()
shot("rt-list-after")
rec("conversation-list-realtime", stl in (200, 201) and body_list in la_list and body_list not in lb_list, f"http {stl}")

# ---------- 0c) «بيكتب...» في صف المحادثة بدل آخر رسالة ----------
out_lo = peer("list-on")
time.sleep(4)
shot("rt-list-typing-on")
lton = text()
rec("list-typing-shown", "يكتب الآن" in lton and body_list not in lton, "row shows typing" if "يكتب الآن" in lton else "no typing in list")
out_lf = peer("list-off")
time.sleep(4)
shot("rt-list-typing-off")
ltoff = text()
rec("list-typing-reverts-to-last-message", "يكتب الآن" not in ltoff and body_list in ltoff, "last message back")

# ---------- 1) رسالة توصل والشات مفتوح ----------
watch = subprocess.Popen(["node", "scripts/rt_peer.mjs", "watch", "120"], stdout=open(f"{OUT}/rt_peer.log", "w"), stderr=subprocess.STDOUT, env=penv())
go(f"chat/{QA2}", 12)
time.sleep(4)
before = text()
shot("dm-before")
body = "اختبار لحظي " + str(int(time.time()) % 100000)
st, _ = http("POST", SB + "/rest/v1/direct_messages", {"sender_id": QA2, "recipient_id": QA, "body": body}, tok2)
time.sleep(5)
after = text()
shot("dm-after")
rec("dm-realtime-insert", st in (200, 201) and body in after and body not in before, f"http {st}")

# ---------- 1b) «بيكتب...» من التطبيق للطرف التاني ----------
time.sleep(3)
ed = next((n for n in nodes() if "EditText" in (n.get("class") or "")), None)
if ed:
    tap_node(ed)
    time.sleep(1)
sh("shell", "input", "text", "typing%stest")
time.sleep(5)
log = open(f"{OUT}/rt_peer.log").read() if os.path.exists(f"{OUT}/rt_peer.log") else ""
rec("typing-signal-sent-by-app", QA in log and '"typing":true' in log.replace(" ", ""), "peer log has typing:true from app" if QA in log else "no typing event in peer log")
for _ in range(16):
    sh("shell", "input", "keyevent", "67")
time.sleep(2)

# ---------- 1c) «بيكتب...» من الطرف التاني على الشاشة ----------
out_on = peer("type-on")
time.sleep(3)
shot("rt-typing-on")
ton = text()
rec("typing-indicator-shown", "يكتب الآن" in ton, out_on.strip()[:60])
out_off = peer("type-off")
time.sleep(3)
shot("rt-typing-off")
toff = text()
rec("typing-indicator-hidden", "يكتب الآن" not in toff, out_off.strip()[:60])

# ---------- 1d) السكرول ينزل على الرسالة الجديدة لو انت في الآخر ----------
sbefore = text()
shot("rt-scroll-before")
sbody = "سكرول لحظي " + str(int(time.time()) % 100000)
sts, _ = http("POST", SB + "/rest/v1/direct_messages", {"sender_id": QA2, "recipient_id": QA, "body": sbody}, tok2)
time.sleep(6)
safter = text()
shot("rt-scroll-after")
rec("dm-new-message-visible-no-scroll", sts in (200, 201) and sbody in safter and sbody not in sbefore, f"http {sts} no manual scroll")
try:
    watch.terminate()
except Exception:
    pass

# ---------- 2) علامة واحدة ثم علامتين لما الطرف التاني يقرا ----------
now = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())
stm, mine = http("POST", SB + "/rest/v1/direct_messages", {"sender_id": QA, "recipient_id": QA2, "body": "ticktest " + str(int(time.time()) % 1000)}, tok1, {"Prefer": "return=representation"})
mid = mine[0]["id"] if isinstance(mine, list) and mine else None
time.sleep(5)
shot("tick-one")
t1 = text()
rec("tick-one-before-read", bool(mid) and ("اتبعتت" in t1) and ("اتقرأت" not in t1) and ("اتسلمت" not in t1), f"http {stm}")
if mid:
    http("PATCH", f"{SB}/rest/v1/direct_messages?id=eq.{mid}", {"delivered_at": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())}, tok2)
time.sleep(5)
t1b = text()
shot("tick-delivered")
rec("tick-two-delivered", bool(mid) and "اتسلمت" in t1b and "اتقرأت" not in t1b, "one tick -> two grey ticks")
if mid:
    http("PATCH", f"{SB}/rest/v1/direct_messages?id=eq.{mid}", {"read_at": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())}, tok2)
time.sleep(5)
t2 = text()
shot("tick-two")
rec("tick-two-after-read", bool(mid) and "اتقرأت" in t2 and "اتسلمت" not in t2, "two ticks turn coloured")

# ---------- 3) تعليق يوصل والمنشور مفتوح ----------
stp, prow = http("POST", SB + "/rest/v1/posts",
                 {"author_id": QA, "body": "منشور لحظي " + str(int(time.time()) % 100000), "audience": "public"},
                 tok1, {"Prefer": "return=representation"})
pid = prow[0]["id"] if isinstance(prow, list) and prow else None
rec("rt-post-setup", bool(pid), f"http {stp}")
if not pid:
    open(f"{OUT}/results_rt.txt", "w").write("\n".join(res) + "\n"); raise SystemExit
go(f"post/{pid}", 8)
cbefore = text()
shot("comment-before")
cbody = "تعليق لحظي " + str(int(time.time()) % 100000)
st2, _ = http("POST", SB + "/rest/v1/comments", {"post_id": pid, "author_id": QA2, "body": cbody}, tok2)
time.sleep(5)
cafter = text()
shot("comment-after")
rec("comment-realtime-insert", st2 in (200, 201) and cbody in cafter, f"http {st2}")

# ---------- 4) تفاعل يوصل والمنشور مفتوح ----------
lb = text()
shot("react-before")
st3, _ = http("POST", SB + "/rest/v1/post_reactions", {"post_id": pid, "user_id": QA2, "reaction": "like"}, tok2,
              {"Prefer": "resolution=merge-duplicates,return=representation"})
time.sleep(5)
lafter = text()
shot("react-after")
rec("reaction-realtime", st3 in (200, 201) and lafter != lb, f"http {st3}")

# ---------- 5) إشعار في القائمة من غير refresh ----------
go("notifications", 8)
nbefore = text()
shot("notif-before")
st4, _ = http("POST", SB + "/rest/v1/comments", {"post_id": pid, "author_id": QA2, "body": "notif test " + str(int(time.time()) % 100000)}, tok2)
time.sleep(7)
nafter = text()
shot("notif-after")
rec("notification-list-realtime", st4 in (200, 201) and nafter != nbefore, f"http {st4}")

# ---------- 7) ونسة الصباح: سؤال النهارده جاي من السيرفر ----------
import datetime
try:
    from zoneinfo import ZoneInfo
    today = datetime.datetime.now(ZoneInfo("Africa/Cairo")).strftime("%Y-%m-%d")
except Exception:
    today = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 2 * 3600))
stq, qrows = http("GET", SB + f"/rest/v1/morning_questions?active_on=eq.{today}&select=question", tok=tok1)
qtext = qrows[0].get("question", "") if isinstance(qrows, list) and qrows else ""
go("morning", 10)
time.sleep(3)
mtext = text()
shot("rt-morning")
rec("morning-today-question", bool(qtext) and qtext[:22] in mtext, (qtext[:44] or "no question for today"))

# ---------- 6) push والتطبيق في الخلفية/مقفول ----------
# ملاحظة: force-stop بيحط التطبيق في حالة stopped وأندرويد بيقطع FCM خلاص،
# فبنعمل زي المستخدم: خروج للهوم وبعدين قتل العملية.
sh("shell", "input", "keyevent", "3"); time.sleep(3)
sh("shell", "am", "kill", PKG); time.sleep(3)
pbody = "push test " + str(int(time.time()) % 100000)
http("POST", SB + "/rest/v1/direct_messages", {"sender_id": QA2, "recipient_id": QA, "body": pbody}, tok2)
seen = False
for i in range(15):
    time.sleep(10)
    sh("shell", "cmd", "statusbar", "expand-notifications"); time.sleep(1.5)
    t = text()
    if "ونس" in t or "WANAS" in t or pbody in t:
        seen = True; break
    sh("shell", "cmd", "statusbar", "collapse"); time.sleep(1)
shot("push-shade")
rec("push-closed-app", seen, "shade" if seen else "no wanas notification in shade")
sh("shell", "cmd", "statusbar", "collapse")

open(f"{OUT}/results_rt.txt", "w").write("\n".join(res) + "\n")
print("\n".join(res))
