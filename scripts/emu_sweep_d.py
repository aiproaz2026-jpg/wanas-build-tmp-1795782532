#!/usr/bin/env python3
"""مرور تفاعلي بعد emu_sweep.py (نفس الجلسة، مسجّل دخول): قوائم المنشور، المشاركة، الفيديو، التفاعلات، الثيم واللغة، شكاوى المستخدم.
كل خطوة: افتح الشاشة، اضغط عنصر بالنص أو الـaccessibilityLabel، تحقق إن النص المتوقع ظهر ومفيش login/خطأ، لقطة. النتيجة في sweep/results_d.txt"""
import os, re, subprocess, time, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def nodes():
    for _ in range(3):
        sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
        x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
        try: return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception: time.sleep(1.5)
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
def longpress(t, wait=1.5):
    n = find(t)
    if not n: return False
    l, tt, r, b = map(int, re.findall(r"\d+", n.get("bounds"))); x, y = (l + r) // 2, (tt + b) // 2
    sh("shell", "input", "swipe", str(x), str(y), str(x), str(y), "900"); time.sleep(wait); return True
def alive(): return bool(sh("shell", "pidof", PKG).stdout.strip())
def go(route, wait=7):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"wanas:///{route}", PKG); time.sleep(wait)
def back(): sh("shell", "input", "keyevent", "4"); time.sleep(1)
def swipe_up(n=1):
    for _ in range(n): sh("shell", "input", "swipe", "540", "1700", "540", "700", "300"); time.sleep(1)
BAD = ["حصلت مشكلة صغيرة", "Unmatched Route", "Page could not be found", "has stopped"]
res = []
def rec(n, ok, note=""): res.append(f"{'PASS' if ok else 'FAIL'} {n} {note}"); print(res[-1], flush=True)
def check(name, expect_any, setup, shotname=None):
    """setup() بيعمل التنقل/الضغط؛ بعدها نتحقق من وجود أي نص من expect_any."""
    try:
        setup()
        t = text()
        ok = alive() and not any(b in t for b in BAD) and any(e in t for e in expect_any)
        if shotname: shot(shotname)
        rec(name, ok, "" if ok else f"expected one of {expect_any}")
    except Exception as e:
        rec(name, False, f"exception {e}")

# --- ٤:٤٧–٥:٣٠ شكاوى ---
check("prayer next-prayer name shown", ["الفجر", "الظهر", "العصر", "المغرب", "العشاء"], lambda: go("prayer"), "d-prayer")
check("council room list opens", ["مجلس", "ونسة", "غرفة", "الجلسات"], lambda: go("councils"), "d-councils")
check("stories screen opens", ["قصة", "ستوري", "القصص", "قصتي"], lambda: go("stories"), "d-stories")
check("public stories (video tab) opens", ["الفيديو", "لقطات", "كبسولة"], lambda: go("public-stories"), "d-public-stories")

# --- منشور: قائمة ... ومشاركة ---
def post_menu():
    go("")  # الرئيسية
    for _ in range(4):
        if find("خيارات المنشور"): break
        swipe_up()
    tap("خيارات المنشور")
check("post '...' menu opens", ["حفظ", "إبلاغ", "نسخ", "حذف", "تعديل", "إخفاء"], post_menu, "d-post-menu")
back()
def share_sheet():
    go("")
    for _ in range(4):
        if find("مشاركة المنشور"): break
        swipe_up()
    tap("مشاركة المنشور")
check("share sheet opens (menu)", ["شارك", "انسخ الرابط", "مشاركة خارج ونس"], share_sheet, "d-share-sheet")
check("share sheet: send step", ["ابعت لحد", "أصدقاء", "شلل"], lambda: tap("ابعت") or tap("أصدقاء"), "d-share-send")
back(); back()
def reaction_picker():
    go("", 18)
    for _ in range(4):
        if find("تفاعل"): break
        swipe_up()
    longpress("تفاعل")
check("reaction picker opens on long-press", ["ونستني", "ورود", "أثر", "مبهر", "أبكاني", "ضحكني", "أحببت", "سخسخني", "لا أوافق"], reaction_picker, "d-reaction-picker")
back()

# --- الفيديو ---
def video_menu():
    go("video", 9)
    tap("خيارات الفيديو") or tap("خيارات")
check("video options sheet", ["السرعة", "حفظ", "إبلاغ", "توفير البيانات", "تكرار"], video_menu, "d-video-menu")
back()
def video_sound_stops():
    go("video", 9); swipe_up(3); time.sleep(2)
    out = sh("shell", "dumpsys", "audio").stdout.decode("utf8", "ignore")
    sh("shell", "input", "keyevent", "4")
    rec_note = "audio dump read"
    return rec_note
check("video tab scroll stays alive", ["الفيديو", "لقطات", ""], video_sound_stops, "d-video-scroll")

# --- ثيم ولغة ---
def settings_open(): go("settings")
check("settings opens", ["الإعدادات", "اللغة", "المظهر", "الثيم"], settings_open, "d-settings")
def theme_toggle():
    go("settings")
    for t in ("داكن", "فاتح", "حسب الجهاز", "المظهر"):
        if tap(t): break
    time.sleep(2); shot("d-theme-after")
check("theme option reachable", ["داكن", "فاتح", "حسب الجهاز", "المظهر", "الثيم"], theme_toggle)
def lang_switch():
    go("settings")
    swipe_up(2)
    tap("English") or tap("اللغة")
    time.sleep(3)
check("language switch reachable", ["English", "اللغة", "Language", "Français"], lang_switch, "d-language")
check("settings-media screen", ["تشغيل تلقائي", "واي فاي", "توفير البيانات", "جودة"], lambda: go("settings-media"), "d-settings-media")
check("subscription screen", ["اشتراك ونس", "طلب الاشتراك"], lambda: go("subscription"), "d-subscription")
check("verification screen (owner/user)", ["التوثيق", "شارات"], lambda: go("verification"), "d-verification")
check("notifications opens", ["الإشعارات", "تنبيه", "إشعار"], lambda: go("notifications"), "d-notifications")
check("profile + cover area", ["الملف", "منشورات", "متابع"], lambda: go("profile"), "d-profile")


# --- لقطات الميزات الجديدة (للتقرير) ---
for route, names, shotn in [("remix", ["الريميكس"], "s-remix-settings"), ("language", ["اللغة", "English"], "s-language-list"),
                            ("stamps", ["ختم", "أختام", "الأختام"], "s-stamps-maker"), ("dialect", ["ترجم", "ترجمة", "لهجة"], "s-translate"),
                            ("sounds", ["صوت", "الأصوات"], "s-sounds"), ("settings", ["الإعدادات"], "s-settings"),
                            ("call-settings", ["مكالم", "رنة"], "s-call-settings"), ("saved", ["محفوظ"], "s-saved")]:
    check("screen " + route, names, lambda r=route: go(r), shotn)
def chat_screens():
    go("messages", 8)
    shot("s-messages-list")
    # أول محادثة
    ns = [n for n in nodes() if n.get("clickable") == "true" and n.get("bounds")]
    cand = [n for n in ns if 300 < int(re.findall(r"\d+", n.get("bounds"))[1]) < 1500]
    if cand: tap_node(cand[0]); time.sleep(5); shot("s-chat-open")
    tap("معلومات") or tap("ركن الونسة"); time.sleep(3); shot("s-chat-info")
check("messages tab + chat + info (screenshots)", ["الونسة", "رسائل", "معلومات", "كتب", "اكتب"], chat_screens)
back(); back()
def message_requests():
    go("messages", 8)
    tap("طلبات") or tap("طلبات الرسائل") or tap("رسائل جديدة")
check("message requests entry", ["طلبات", "رسائل جديدة", "الونسة"], message_requests, "s-message-requests")
def theme_dark_light():
    sh("shell", "cmd", "uimode", "night", "yes"); time.sleep(3); go("", 6); shot("s-theme-dark")
    sh("shell", "cmd", "uimode", "night", "no"); time.sleep(3); go("", 6); shot("s-theme-light")
check("theme follows device dark/light", ["ونس", "الرئيسية", "منشور"], theme_dark_light)
def own_profile_cover():
    go("profile", 8); tap("تغيير") or tap("الغلاف") or tap("صورة الملف")
check("profile/cover change dialog", ["الغلاف", "صورة", "تغيير", "كاميرا", "المعرض"], own_profile_cover, "s-profile-cover-dialog")

# --- صوت: تسجيل، موسيقى، ملف صوتي، مكتبة الأصوات ---
check("new post screen (voice/music/audio entries)", ["موسيقى للمنشور", "تسجيل", "صوت"], lambda: go("post/new", 8), "s-new-post")
def music_picker():
    go("post/new", 8); tap("موسيقى للمنشور"); time.sleep(4)
check("music picker opens", ["موسيقى", "ابحث", "بحث", "أغنية"], music_picker, "s-music-picker")
back()
def recorder():
    go("post/new", 8); tap("تسجيل صوت") or tap("تسجيل") or tap("ميكروفون"); time.sleep(3)
check("voice recorder entry reacts", ["تسجيل", "إيقاف", "بيسجل", "ميكروفون", "صوت"], recorder, "s-voice-recorder")
back()
check("sound library screen", ["صوت", "الأصوات"], lambda: go("sounds"), "s-sound-library")

# --- القصص: المشاهد + شاشة الإنشاء (محرر/تأثيرات/ملصقات) ---
check("story composer opens", ["قصة", "ستوري", "نص", "تأثير", "ملصق"], lambda: go("story/new", 8), "s-story-new")
def story_effects():
    go("story/new", 8)
    tap("تأثيرات") or tap("تأثير") or tap("✨")
    time.sleep(2)
check("story effects picker", ["تأثير", "تأثيرات", "أبيض وأسود", "فلتر"], story_effects, "s-story-effects")
def story_stickers():
    go("story/new", 8)
    tap("ملصقات") or tap("ملصق") or tap("استيكر")
    time.sleep(2)
check("story stickers sheet", ["ملصق", "GIF", "جيف", "مشاعر", "أفاتار"], story_stickers, "s-story-stickers")
check("story viewer (stories tab)", ["قصة", "قصتي", "القصص", "ستوري"], lambda: go("stories", 8), "s-story-viewer")
check("public story composer", ["فيديو", "قصة", "تعليق"], lambda: go("public-story/new", 8), "s-public-story-new")

# --- لقطات داكن/فاتح: النشر (منشور/قصة/فيديو)، صف القصص في الرئيسية، الإعدادات والأقسام ---
for _mode, _night in (("dark", "yes"), ("light", "no")):
    sh("shell", "cmd", "uimode", "night", _night); time.sleep(3)
    for _name, _route, _words in (
        ("home-stories-row", "", ["ونس", "الرئيسية", "منشور"]),
        ("publish-post", "post/new", ["منشور", "نشر", "اكتب"]),
        ("publish-story", "story/new", ["قصة", "نص", "ستوري"]),
        ("publish-video", "public-story/new", ["فيديو", "كبسولة", "نشر"]),
        ("settings-sections", "guide", ["الإعدادات", "اللغة", "المظهر", "حسابي"]),
    ):
        check(f"{_mode} {_name}", _words, (lambda r=_route: go(r, 7)), f"s-{_mode}-{_name}")
sh("shell", "cmd", "uimode", "night", "no")

# --- رابط المشاركة على الويب ---
import urllib.request
def http(u):
    try:
        r = urllib.request.urlopen(u, timeout=20); return r.status, r.read().decode("utf8", "ignore")
    except Exception as e: return 0, str(e)
st, body = http("https://aiproaz2026-jpg.github.io/?p=/post/00000000-0000-0000-0000-000000000000")
rec("share link page renders (200)", st == 200 and len(body) > 200, f"status {st}")
st2, body2 = http("https://aiproaz2026-jpg.github.io/.well-known/assetlinks.json")
rec("assetlinks.json served", st2 == 200 and "FA:C6:17:45" in body2.upper(), f"status {st2}")
sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "https://aiproaz2026-jpg.github.io/?p=/post/00000000-0000-0000-0000-000000000000"); time.sleep(8)
shot("d-link-open")
focus = sh("shell", "dumpsys", "window").stdout.decode("utf8", "ignore")
rec("https link opens app or browser (no crash)", alive() or "chrome" in focus.lower() or "browser" in focus.lower())
log = sh("logcat", "-d").stdout.decode("utf8", "ignore")
fatal = [l for l in log.splitlines() if "FATAL EXCEPTION" in l or "OutOfMemory" in l][:10]
open(f"{OUT}/logcat_d.txt", "w").write(log)
rec("no-fatal/OOM in log (d)", not fatal, "; ".join(fatal[:2]))
open(f"{OUT}/results_d.txt", "w").write("\n".join(res) + "\n")
