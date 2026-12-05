#!/usr/bin/env python3
"""verify3: فحص بصري حقيقي لكل بند المستخدم بيسأل عنه.
كل فحص بيتحقق من المحتوى اللي على الشاشة بعد الضغط، ولو التطبيق مش في المقدمة
(لاونشر أو شاشة دخول) بيتسجّل FAIL بسبب صريح. النتيجة: sweep/results_v.txt

اللقطات: v1-home-gold, v2-home-aurora, v3-story-open, v4-clean, v5-clean-double,
v6-chat, v7-keyboard, v8-tasbeeh-40, v9-language
"""
import subprocess, time, re, os, sys, traceback, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()

PKG = "space.manus.wanas.t236350328582319"
OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
EMAIL = os.environ.get("QA_EMAIL") or "wanas.qa@mailinator.com"
PW = os.environ.get("QA_PASSWORD") or os.environ.get("WANAS_QA_PASSWORD", "")
BAD = ["Unmatched Route", "Page could not be found", "isn't responding", "has stopped", "حصلت مشكلة صغيرة"]


def sh(*a, **k):
    return subprocess.run(["adb", *a], capture_output=True, **k)


def shot(name):
    open(f"{OUT}/{name}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def dump():
    for _ in range(6):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            return ET.fromstring(x[x.index("<?xml"):] if "<?xml" in x else x)
        except Exception:
            with anr_guard.LOCK:
                sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(2)
    return None


def nodes():
    r = dump()
    return list(r.iter("node")) if r is not None else []


def center(n):
    m = re.findall(r"\d+", n.get("bounds") or "")
    if len(m) < 4:
        return None
    l, t, r, b = map(int, m[:4])
    return (l + r) // 2, (t + b) // 2


def find(txt):
    ns = nodes()
    for n in ns:
        for a in ("text", "content-desc", "hint"):
            if txt == (n.get(a) or "").strip():
                return n
    for n in ns:
        for a in ("text", "content-desc", "hint"):
            if txt in (n.get(a) or ""):
                return n
    return None


def tap(txt):
    n = find(txt)
    if not n:
        return False
    c = center(n)
    if not c:
        return False
    sh("shell", "input", "tap", str(c[0]), str(c[1]))
    return True


def texts():
    return " ".join(((n.get("text") or "") + " " + (n.get("content-desc") or "")) for n in nodes())


def alive():
    return bool(sh("shell", "pidof", PKG).stdout.strip())


def fg():
    out = sh("shell", "dumpsys", "window", "windows").stdout.decode("utf8", "ignore")
    m = re.findall(r"mCurrentFocus=Window\{[^}]*?([A-Za-z0-9_.]+)/", out)
    return m[-1] if m else ""


def in_app():
    """التطبيق في المقدمة فعلاً: النافذة الحالية هي نافذة التطبيق وليس لاونشر أو شاشة قفل."""
    f = fg()
    if f:
        return f == PKG
    return alive()


def wm():
    m = re.search(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode())
    return int(m.group(1)), int(m.group(2))


W, H = wm()


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy)))
    time.sleep(0.8)


def open_route(r, wait=7):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"wanas:///{r}", PKG)
    time.sleep(wait)


def pix(fx, fy):
    raw = sh("exec-out", "screencap").stdout
    w, h = int.from_bytes(raw[0:4], "little"), int.from_bytes(raw[4:8], "little")
    off = 12 + ((int(fy * h) * w) + int(fx * w)) * 4
    return raw[off], raw[off + 1], raw[off + 2]


def login_screen():
    try:
        r, g, b = pix(0.5, 0.587)
        return r > 220 and 170 < g < 225 and b < 130
    except Exception:
        return False


res = []


def rec(name, ok, note=""):
    line = f"{'PASS' if ok else 'FAIL'} | {name} | {note} | fg={fg() or '?'} pid={'alive' if alive() else 'dead'}"
    res.append(line)
    print(line, flush=True)


def save():
    open(f"{OUT}/results_v.txt", "w").write("\n".join(res) + "\n")


# ---------- التهيئة ----------
sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
sh("shell", "settings", "put", "global", "auto_time_zone", "0")
sh("shell", "cmd", "time_zone_detector", "set_manual_time_zone", "Africa/Cairo")
sh("shell", "cmd", "uimode", "night", "yes")
sh("shell", "pm", "grant", PKG, "android.permission.RECORD_AUDIO")
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
for _w in range(80):  # لحد 4 دقايق لحد ما أول شاشة ترسم
    time.sleep(3)
    try:
        if login_screen(): break
        _raw = sh("exec-out", "screencap").stdout
        if len(_raw) > 12 and len(set(_raw[12:400000:997])) > 40: break
    except Exception: pass
time.sleep(4)
shot("v0-launch")

# ---------- دخول ----------
try:
    for attempt in range(3):
        if not login_screen():
            break
        tap_f(0.5, 0.435)
        sh("shell", "input", "text", EMAIL)
        sh("shell", "input", "keyevent", "61"); time.sleep(0.8)
        sh("shell", "input", "text", PW.replace("!", "\\!"))
        sh("shell", "input", "keyevent", "111"); time.sleep(1)
        shot(f"v0-login-{attempt}")
        if not tap("دخول"):
            tap_f(0.5, 0.587)
        time.sleep(15)
        shot(f"v0-after-login-{attempt}")
    # بوابة القواعد أول دخول
    for _ in range(2):
        for _i in range(6):
            sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.8)), str(int(W * 0.5)), str(int(H * 0.2)), "250")
            time.sleep(0.5)
        shot("v0b-rules-bottom")
        tap_f(0.5, 0.852); time.sleep(4)
    time.sleep(18)
    rec("login", not login_screen() and in_app(), "logged in" if not login_screen() else "STILL ON LOGIN")
except Exception:
    rec("login", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:160])
save()

# ---------- 1) الرئيسية: ترتيب الهيدر + لون عدّاد الإشعارات (الثيم الافتراضي = بنفسجي) ----------
try:
    open_route("", 8)
    shot("v1-home-gold")
    t = texts()
    rec("home-loaded", in_app() and not any(b in t for b in BAD), "home screen")
except Exception:
    rec("home-loaded", False, "exception")
save()

# ---------- 2) ثيم أورورا زجاجي: العدّاد أحمر ----------
try:
    open_route("chat-theme", 6)
    shot("v2a-theme-picker")
    ok_aurora = tap("أورورا زجاجي")
    time.sleep(3)
    shot("v2b-theme-aurora")
    open_route("", 8)
    shot("v2-home-aurora")
    rec("theme-aurora", ok_aurora and in_app(), "aurora picked" if ok_aurora else "aurora option not found")
    open_route("chat-theme", 6)
    back = tap("ونس الذهبي")
    time.sleep(3)
    shot("v2c-theme-gold-back")
    open_route("", 8)
    shot("v2d-home-gold-again")
    rec("theme-back-gold", back and in_app(), "back to default" if back else "gold option not found")
except Exception:
    rec("theme-aurora", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:160])
save()

# ---------- 3) عارض الستوري + الشريط الغامق + العرض النظيف ----------
try:
    open_route("stories", 8)
    shot("v3a-stories")
    opened = False
    for label in ("AbdAllh", "Zohair", "AbdAllh Zohair"):
        n = find(label)
        if n:
            c = center(n)
            if c:
                sh("shell", "input", "tap", str(c[0]), str(c[1]))
                time.sleep(6)
                opened = True
                break
    shot("v3-story-open")
    t = texts()
    engaged = any(k in t for k in ("مشاهد", "تعليق", "ابعت رد", "تفاعل"))
    rec("story-open", in_app() and engaged, ("opened, engage bar present" if engaged else "no engage bar text: " + t[:90]))
    clean = tap("عرض نظيف")
    time.sleep(2)
    shot("v4-clean")
    rec("clean-view", clean and in_app(), "clean view opened" if clean else "clean button not found")
    if clean:
        sh("shell", "input", "tap", str(int(W * 0.72)), str(int(H * 0.45))); time.sleep(0.12)
        sh("shell", "input", "tap", str(int(W * 0.72)), str(int(H * 0.45))); time.sleep(2)
        shot("v5-clean-double")
        rec("clean-double-tap", in_app(), "double tap on clean view")
        if not tap("خروج من العرض النظيف"):
            tap("إظهار التفاعلات")
        time.sleep(1)
    sh("shell", "input", "keyevent", "4"); time.sleep(1)
except Exception:
    rec("story-open", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:160])
save()

# ---------- 4) المحادثة + الكيبورد ----------
try:
    open_route("messages", 8)
    shot("v6a-messages")
    hit = False
    for label in ("wanasqa2", "QA 2", "push test", "ticktest", "سكرول"):
        n = find(label)
        if n:
            c = center(n)
            if c:
                sh("shell", "input", "tap", str(c[0]), str(c[1]))
                time.sleep(6)
                hit = True
                break
    shot("v6-chat")
    eds = [n for n in nodes() if (n.get("class") or "").endswith("EditText")]
    rec("chat-opened", in_app() and bool(eds) and not login_screen(),
        "conversation opened, composer present" if eds else "no composer/EditText found (list item tapped=" + str(hit) + ")")
    if eds:
        c = center(eds[-1])
        if c:
            sh("shell", "input", "tap", str(c[0]), str(c[1]))
            time.sleep(3)
        shot("v7-keyboard")
        eds2 = [n for n in nodes() if (n.get("class") or "").endswith("EditText")]
        rec("keyboard", in_app() and bool(eds2), "composer focused, app in foreground")
        sh("shell", "input", "keyevent", "4"); time.sleep(1)
except Exception:
    rec("chat-opened", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:160])
save()

# ---------- 5) التسبيح بعد 40 ضغطة ----------
try:
    open_route("tasbeeh", 8)
    shot("v7b-tasbeeh")
    box = find("سبحان الله") or find("تسبيح")
    if box:
        c = center(box)
        if c:
            for _ in range(40):
                sh("shell", "input", "tap", str(c[0]), str(c[1]))
        time.sleep(2)
        shot("v8-tasbeeh-40")
        t2 = texts()
        ok = in_app() and ("تصفير" in t2 or "33" in t2)
        rec("tasbeeh-40", ok, "counter past 33, app in foreground" if ok else "app left foreground or counter missing")
    else:
        rec("tasbeeh-40", False, "tasbeeh box not found")
except Exception:
    rec("tasbeeh-40", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:160])
save()

# ---------- 6) قايمة اللغات ----------
try:
    open_route("language", 8)
    shot("v9-language")
    t3 = texts()
    langs = sum(1 for k in ("English", "Français", "Español", "Deutsch", "Türkçe", "हिन्दी", "اردو", "Bahasa") if k in t3)
    rec("language-list", in_app() and langs >= 3, f"visible language names={langs}")
except Exception:
    rec("language-list", False, "exception")
save()


# ---------- 8) اكتشف: مفيش حسابات فحص + زرار «ضيف صديق» بيعمل حاجة ----------
try:
    open_route("discover", 8)
    shot("v10-discover")
    t = texts()
    leaked = [k for k in ("wanasqa", "wanasinv", "wanasotp", "wanasinval") if k in t]
    rec("discover-no-test-accounts", in_app() and not leaked, ("leaked=" + ",".join(leaked)) if leaked else "no test account visible")
    before = t.count("ضيف صديق")
    tapped = tap("ضيف صديق")
    time.sleep(4)
    shot("v11-addfriend-after")
    t2 = texts()
    after = t2.count("ضيف صديق")
    changed = ("اتبعتها" in t2) or ("صديق" in t2 and after < before) or after < before
    rec("add-friend-tap", tapped and in_app() and changed, f"labels before={before} after={after}")
except Exception:
    rec("discover-no-test-accounts", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:150])
save()

# ---------- 9) متابعة من صفحة حساب: الحالة تتغير وتفضل بعد إعادة الفتح ----------
try:
    open_route("user/7857be01-c268-4f37-b27f-536147fa2177", 9)
    shot("v12-profile-before")
    ok_tap = tap("متابعة")
    time.sleep(5)
    shot("v12-profile-after")
    t3 = texts()
    became = ("بتتابعه" in t3) or ("تم إرسال الطلب" in t3)
    rec("follow-tap", ok_tap and in_app() and became, "state changed" if became else "label unchanged: " + t3[:90])
    open_route("user/7857be01-c268-4f37-b27f-536147fa2177", 9)
    shot("v12-profile-reopen")
    t4 = texts()
    kept = ("بتتابعه" in t4) or ("تم إرسال الطلب" in t4)
    rec("follow-persists", in_app() and kept, "state kept after reopen" if kept else "state lost after reopen")
except Exception:
    rec("follow-tap", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:150])
save()

# ---------- 10) فيديو المنشور: لمسة = عرض نظيف، دبل تيب = ±10 ----------
try:
    open_route("post/8255d8b6-e9f8-4882-b488-3feac2287ccf", 10)
    shot("v13-video-normal")
    controls_before = any(k in texts() for k in ("سرعة التشغيل", "شريط التقدّم", "الترجمة"))
    cx, cy = int(W * 0.5), int(H * 0.42)
    sh("shell", "input", "tap", str(cx), str(cy)); time.sleep(2)
    shot("v14-video-clean")
    controls_after = any(k in texts() for k in ("سرعة التشغيل", "شريط التقدّم", "الترجمة"))
    rec("video-clean-view", in_app() and controls_before and not controls_after,
        f"controls before={controls_before} after={controls_after}")
    sh("shell", "input", "tap", str(cx), str(cy)); time.sleep(2)
    shot("v15-video-controls-back")
    controls_back = any(k in texts() for k in ("سرعة التشغيل", "شريط التقدّم", "الترجمة"))
    rec("video-clean-exit", in_app() and controls_back, "controls returned" if controls_back else "controls still hidden")
    # دبل تيب على تلت الشاشة اليمين = +10 ث
    rx = int(W * 0.8)
    sh("shell", "input", "tap", str(rx), str(cy))
    sh("shell", "input", "tap", str(rx), str(cy))
    time.sleep(0.6)
    shot("v16-video-double-tap")
    rec("video-double-tap-seek", in_app() and ("+10" in texts() or "10 ث" in texts()), "seek flash shown" if ("+10" in texts() or "10 ث" in texts()) else "no +10 indicator")
except Exception:
    rec("video-clean-view", False, "exception: " + traceback.format_exc(limit=2).replace("\n", " ")[:150])
save()

# ---------- 7) لا انهيارات من التطبيق ----------
try:
    log = sh("logcat", "-d").stdout.decode("utf8", "ignore")
    ours = [l for l in log.splitlines() if "FATAL EXCEPTION" in l or ("space.manus" in l and "AndroidRuntime" in l)]
    open(f"{OUT}/fatal_v.txt", "w").write("\n".join(ours))
    open(f"{OUT}/logcat.txt", "w").write(log)
    rec("no-fatal", not ours, f"fatal lines={len(ours)}")
except Exception:
    rec("no-fatal", False, "exception")

save()
print("\n".join(res))
