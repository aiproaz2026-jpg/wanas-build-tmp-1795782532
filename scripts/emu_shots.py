#!/usr/bin/env python3
"""لقطات إثبات للثلاثة: الشات والكيبورد مفتوح + مشغّل الفيديو وعمود الأزرار + شاشة الشارات.

الجلسة بتتحقن في تخزين التطبيق (RKStorage) بدل ما نكتب الإيميل والباسورد في الخانات،
لأن إدخال النص في المحاكي مش موثوق (الخانات بتفضل فاضية). التطبيق بيفتح مسجّل دخول
على طول، وبنصوّر الشاشات المطلوبة.

بيحتاج في البيئة: WANAS_ANON_KEY + QA_EMAIL + QA_PASSWORD.
"""
import json, os, re, sqlite3, subprocess, time, urllib.request

PKG = "space.manus.wanas.t236350328582319"
SUPA = "https://jsahypfghttityckdkpu.supabase.co"
ANON = os.environ.get("WANAS_ANON_KEY", "")
EMAIL = os.environ.get("QA_EMAIL") or "wanas.qa@mailinator.com"
PASSWORD = os.environ.get("QA_PASSWORD") or os.environ.get("WANAS_QA_PASSWORD", "")
QA2_EMAIL = os.environ.get("QA2_EMAIL") or "wanas.qa2@mailinator.com"
QA2_PW = os.environ.get("WANAS_QA2_PASSWORD", "")
OUT = "sweep"
os.makedirs(OUT, exist_ok=True)
res = []


def sh(*a):
    return subprocess.run(["adb", *a], capture_output=True)


def rec(name, note=""):
    line = f"{name} | {note}"
    res.append(line)
    print(line, flush=True)


def shot(name):
    open(f"{OUT}/shot-{name}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
    rec("shot", name)


def tap(x, y, wait=1.6):
    sh("shell", "input", "tap", str(int(x)), str(int(y)))
    time.sleep(wait)


def key(code):
    sh("shell", "input", "keyevent", str(code))


def screen_size():
    m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode("utf8", "ignore"))
    return (int(m[-1][0]), int(m[-1][1])) if m else (1080, 2400)


def grant_session():
    """تسجيل دخول بالـREST بدل الخانات، وبنرجّع بيانات الجلسة."""
    body = json.dumps({"email": EMAIL, "password": PASSWORD}).encode()
    req = urllib.request.Request(
        SUPA + "/auth/v1/token?grant_type=password",
        data=body,
        headers={"apikey": ANON, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as x:
        tok = json.loads(x.read())
    sess = {
        "access_token": tok["access_token"],
        "refresh_token": tok["refresh_token"],
        "expires_at": int(time.time()) + int(tok.get("expires_in") or 3600) - 120,
        "expires_in": tok.get("expires_in"),
        "token_type": tok.get("token_type") or "bearer",
        "user": tok["user"],
    }
    rec("session", tok["user"]["id"])
    return tok["user"]["id"], sess


def inject(sess):
    """بنكتب الجلسة في نسخة AsyncStorage الاحتياطية اللي التطبيق بيقرأ منها."""
    sh("root")
    time.sleep(4)
    sh("wait-for-device")
    sh("shell", "am", "force-stop", PKG)
    time.sleep(3)
    db = f"/data/data/{PKG}/databases/RKStorage"
    r = sh("pull", db, "/tmp/rk.db")
    if b"No such file" in r.stderr + r.stdout or not os.path.exists("/tmp/rk.db"):
        rec("inject", "no RKStorage file")
        return False
    key = "wanas.auth.mirror.sb-jsahypfghttityckdkpu-auth-token"
    con = sqlite3.connect("/tmp/rk.db")
    con.execute("create table if not exists catalystLocalStorage (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    con.execute("insert or replace into catalystLocalStorage(key, value) values(?, ?)", (key, json.dumps(sess)))
    # قواعد المجتمع بتظهر أول دخول وتغطي الشاشة — بنعلّمها مقبولة
    con.execute("insert or replace into catalystLocalStorage(key, value) values(?, ?)", ("wanas.rules.accepted.v1", "1"))
    con.commit()
    con.close()
    sh("push", "/tmp/rk.db", db)
    owner = sh("shell", "stat", "-c", "%u", f"/data/data/{PKG}").stdout.decode().strip() or "10234"
    sh("shell", "chown", f"{owner}:{owner}", db)
    sh("shell", "chmod", "660", db)
    rec("inject", f"ok owner={owner}")
    return True


LAUNCHER = "com.google.android.apps.nexuslauncher"


def kill_launcher():
    """الـlauncher بيعلّق على المحاكي وبيطلع حوار ANR بيغطي الشاشة وياكل اللمسات — بنقفله."""
    sh("shell", "am", "force-stop", LAUNCHER)
    time.sleep(1)


def dismiss_anr(W, H):
    """دوس «Wait» في حوار ANR لو ظهر (مكانه ثابت تقريبًا في نص الشاشة)."""
    sh("shell", "input", "tap", str(int(W * 0.30)), str(int(H * 0.565)))
    time.sleep(1)


def quiet_system():
    """نقفل حوارات ANR/الكراش عشان ماتاكلش اللمسات (Pixel Launcher isn't responding...)."""
    sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
    sh("shell", "settings", "put", "global", "anr_show_background", "0")
    sh("shell", "settings", "put", "secure", "anr_show_background", "0")


def start_app():
    sh("shell", "am", "force-stop", PKG)
    time.sleep(2)
    sh("shell", "am", "start", "-n", f"{PKG}/.MainActivity")
    time.sleep(20)


def open_url(url, wait=12):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", url)
    time.sleep(wait)




def kb_shown():
    """الكيبورد مفتوح فعلًا؟ (بنقيسه من نظام أندرويد نفسه، مش من الصورة)."""
    out = sh("shell", "dumpsys", "input_method").stdout.decode("utf8", "ignore")
    return "mInputShown=true" in out


def rest(token, method, path, body=None, prefer=None):
    """نداء REST بجلسة صاحب الحساب (من غير service_role)."""
    headers = {"apikey": ANON, "Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    if prefer:
        headers["Prefer"] = prefer
    req = urllib.request.Request(SUPA + "/rest/v1" + path, data=json.dumps(body).encode() if body is not None else None, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as x:
            raw = x.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        return {"_err": e.code, "_body": e.read().decode("utf8", "ignore")[:200]}
    except Exception as e:  # noqa: BLE001
        return {"_err": str(e)}


def seed_story():
    """قصة من حساب تاني (QA2) عشان شريط الرد يظهر (المالك مابيشوفش شريط الرد)."""
    if not (QA2_EMAIL and QA2_PW):
        rec("story", "no qa2 creds")
        return None
    try:
        t2 = login(QA2_EMAIL, QA2_PW)
    except Exception as e:  # noqa: BLE001
        rec("story", f"qa2 login failed: {e}")
        return None
    tok = t2["access_token"]
    uid2 = t2["user"]["id"]
    row = {
        "user_id": uid2,
        "media_url": "ai-video/184ce6a8-c7b0-436d-9937-def230ef54ce/1795976178840.mp4",
        "media_type": "video",
        "caption": "zz",
        "audience": "public",
        "expires_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 86400)),
    }
    res = rest(tok, "POST", "/stories", row, prefer="return=representation")
    if isinstance(res, list) and res:
        rec("story", f"seeded {res[0].get('id')}")
        return res[0].get("id"), tok
    res2 = rest(tok, "POST", "/stories", {k: v for k, v in row.items() if k != "caption"}, prefer="return=representation")
    if isinstance(res2, list) and res2:
        rec("story", f"seeded2 {res2[0].get('id')}")
        return res2[0].get("id"), tok
    rec("story", f"seed failed {res2}")
    return None


def login(email, pw):
    body = json.dumps({"email": email, "password": pw}).encode()
    req = urllib.request.Request(SUPA + "/auth/v1/token?grant_type=password", data=body,
                                 headers={"apikey": ANON, "Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=60) as x:
        return json.loads(x.read())


def main():
    if not (ANON and EMAIL and PASSWORD):
        rec("env", "missing WANAS_ANON_KEY / QA_EMAIL / QA_PASSWORD")
        return
    quiet_system()
    kill_launcher()
    uid, sess = grant_session()

    # التطبيق لازم يفتح مرة عشان ملف التخزين يتعمل، وبعدها بنحقن الجلسة ونعيد التشغيل
    start_app()
    shot("00-before-inject")
    if not inject(sess):
        return
    start_app()
    shot("01-after-inject")

    W, H = screen_size()
    rec("screen", f"{W}x{H}")

    # 1) الشات + الكيبورد مفتوح (المطلوب: الخانة فوق الكيبورد)
    open_url(f"wanas://chat/{uid}", 14)
    kill_launcher()
    dismiss_anr(W, H)
    shot("02-chat")
    dismiss_anr(W, H)
    tap(W * 0.5, H * 0.938, 4)        # خانة الكتابة (تحت خالص فوق شريط النظام)
    shot("03-chat-keyboard")
    key(4)                            # اقفل الكيبورد
    time.sleep(2)

    # 2) مشغّل الفيديو: الضغط على رسالة الفيديو في نفس الشات
    for i, fy in enumerate((0.72, 0.66, 0.78)):
        dismiss_anr(W, H)
        tap(W * 0.5, H * fy, 5)
        name = f"04-video-{i}"
        shot(name)
        # المشغّل بيملأ الشاشة بفيديو شغّال = ملف أكبر بكتير من شاشة الشات
        if os.path.getsize(f"{OUT}/shot-{name}.png") > 400_000:
            break
    key(4)
    time.sleep(2)

    # 3) شاشة الشارات — الجزء العلوي وبعدين قسم الألوان
    open_url("wanas://verification", 14)
    shot("05-badges-top")
    sh("shell", "input", "swipe", str(W // 2), str(int(H * 0.8)), str(W // 2), str(int(H * 0.35)), "400")
    time.sleep(2)
    shot("06-badges-colors")
    sh("shell", "input", "swipe", str(W // 2), str(int(H * 0.8)), str(W // 2), str(int(H * 0.35)), "400")
    time.sleep(2)
    shot("07-badges-colors2")

    # 4) رد الاستوري + الكيبورد مفتوح (الستوري من حساب تاني)
    seeded = seed_story()
    if seeded:
        sid, tok2 = seeded
        open_url(f"wanas://stories?open={sid}&t={int(time.time())}", 18)
        kill_launcher()
        dismiss_anr(W, H)
        shot("08-story")
        for i, fy in enumerate((0.93, 0.965, 0.88, 0.90)):
            dismiss_anr(W, H)
            tap(W * 0.5, H * fy, 4)
            shot(f"09-story-kb-{i}")
            if kb_shown():
                rec("story-kb", f"open at {fy}")
                break
        key(4)
        time.sleep(2)
        rest(tok2, "DELETE", f"/stories?id=eq.{sid}")
        rec("story", f"cleaned {sid}")

    pid = sh("shell", "pidof", PKG).stdout.decode().strip()
    rec("pid", pid or "none")
    kb_log = [l for l in sh("logcat", "-d").stdout.decode("utf8", "ignore").splitlines() if "wanas.kb" in l]
    open(f"{OUT}/kb-insets.txt", "w").write("\n".join(kb_log[-40:]) + "\n")
    rec("kb-insets", str(len(kb_log)))
    log = sh("logcat", "-d", "-t", "400").stdout.decode("utf8", "ignore")
    errs = [l for l in log.splitlines() if re.search(r"FATAL|AndroidRuntime|ReactNativeJS.*(Error|error)", l)]
    open(f"{OUT}/shots-logcat.txt", "w").write("\n".join(errs[-60:]) + "\n")
    rec("errors", str(len(errs)))


try:
    main()
finally:
    open(f"{OUT}/results_shots.txt", "w").write("\n".join(res) + "\n")
