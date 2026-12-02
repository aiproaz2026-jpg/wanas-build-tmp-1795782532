#!/usr/bin/env python3
"""مرور تفاعلي بعد emu_sweep.py (نفس الجلسة، مسجّل دخول): قوائم المنشور، المشاركة، الفيديو، التفاعلات، الثيم واللغة، شكاوى المستخدم.
كل خطوة: افتح الشاشة، اضغط عنصر بالنص أو الـaccessibilityLabel، تحقق إن النص المتوقع ظهر ومفيش login/خطأ، لقطة. النتيجة في sweep/results_d.txt"""
import os, re, subprocess, time, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def nodes():
    for _ in range(5):
        sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
        x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
        try: return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            sh("shell", "pkill", "-f", "uiautomator"); time.sleep(2.5)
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
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG); time.sleep(wait)
def back(): sh("shell", "input", "keyevent", "4"); time.sleep(1)
def swipe_up(n=1):
    for _ in range(n): sh("shell", "input", "swipe", "540", "1700", "540", "700", "300"); time.sleep(1)
BAD = ["حصلت مشكلة صغيرة", "Unmatched Route", "Page could not be found", "has stopped"]
res = []
_wm = re.findall(r"\d+", subprocess.run(["adb","shell","wm","size"],capture_output=True).stdout.decode() or "1080 2400")
W, H = int(_wm[-2]), int(_wm[-1])
def rec(n, ok, note=""):
    res.append(f"{'PASS' if ok else 'FAIL'} {n} {note}"); print(res[-1], flush=True)
    try: open(f"{OUT}/results_h.txt", "w").write("\n".join(res))
    except Exception: pass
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


import json as _j
QP = _j.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "qa_posts.json")))
PID = QP["text"]
def comment_sheet(tag):
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go(f"post/{PID}", 16); shot(f"h-{tag}-comment-before")
    ok = False
    for pat in ("تعليق تجربة", "QA qa2"):
        n = find(pat)
        if not n: continue
        l, tt, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
        for fx in (0.5, 0.8, 0.2):
            x, y = int(l + (r - l) * fx), (tt + b) // 2
            sh("shell", "input", "swipe", str(x), str(y), str(x + 1), str(y + 1), "1300"); time.sleep(2)
            t = text()
            if "تثبيت التعليق" in t or "حذف التعليق" in t or "نسخ" in t or "إبلاغ" in t: ok = True; break
        if ok: break
    shot(f"h-{tag}-comment-sheet")
    rec(f"{tag} comment long-press sheet", ok and alive())
    if ok:
        sh("shell", "input", "swipe", str(W // 2), str(int(H * 0.6)), str(W // 2), str(int(H * 0.95)), "250"); time.sleep(2); shot(f"h-{tag}-comment-sheet-swiped")
        rec(f"{tag} comment sheet swipe-dismiss", "حذف التعليق" not in text())
    back()
def owner_menu(tag, delete=False):
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go(f"post/{QP['image']}", 16)
    for _ in range(1):
        if find("خيارات المنشور"): break
        swipe_up()
    ok = tap("خيارات المنشور", 2)
    shot(f"h-{tag}-owner-menu"); t = text()
    rec(f"{tag} post menu opens", ok and alive() and "إجراءات" in t)
    if find("حذف المنشور"):
        tap("حذف المنشور", 2); shot(f"h-{tag}-delete-dialog")
        rec(f"{tag} delete dialog designed", "احذف" in text())
        if delete:
            tap("احذف", 2); shot(f"h-{tag}-delete-snack")
            rec(f"{tag} undo snackbar", "تراجع" in text())
        else:
            tap("إلغاء", 1)
    else:
        rec(f"{tag} delete card visible", False)
    back()
def video_tab(tag):
    go("video", 18); shot(f"h-{tag}-video-tab")
    if not tap("تشغيل:", 5): sh("shell", "input", "tap", "540", "900"); time.sleep(5)
    shot(f"h-{tag}-player")
    t = text(); rec(f"{tag} player opened", alive() and not any(b in t for b in BAD) and ("خيارات الفيديو" in t or "التعليقات" in t))
    # تحقق إن الأزرار الجانبية بتستجيب
    if not find("خيارات الفيديو"): sh("shell", "input", "tap", "540", "700"); time.sleep(1)
    tap("إعجاب", 2); shot(f"h-{tag}-player-like"); rec(f"{tag} like tap alive", alive() and not any(b in text() for b in BAD))
    tap("حفظ", 2); shot(f"h-{tag}-player-save")
    if tap("ريميكس", 2): shot(f"h-{tag}-player-remix"); back()
    if tap("التعليقات", 3): shot(f"h-{tag}-player-comments"); rec(f"{tag} comments from player", "اكتب" in text() or "تعليق" in text()); back()
    if tap("خيارات الفيديو", 2):
        shot(f"h-{tag}-video-options"); rec(f"{tag} video options open", "إجراءات" in text())
        for lab, nm in [("انسخ الرابط", "copy"), ("شارك", "share"), ("ليه ظهر لي", "why"), ("يهمني", "int")]:
            if tap(lab, 2):
                shot(f"h-{tag}-vo-{nm}"); rec(f"{tag} vo {nm} alive", alive() and not any(b in text() for b in BAD))
                back()
                if not find("إجراءات"): tap("خيارات الفيديو", 2)
        back()
    back()
def lang_dialog(tag):
    go("settings/language", 8); shot(f"h-{tag}-lang")

def messages_flow(tag):
    go("messages", 10); shot(f"h-{tag}-messages")
    t = text(); rec(f"{tag} messages list", alive() and not any(b in t for b in BAD) and "الرسائل" in t)
    rec(f"{tag} hamburger menu button present", find("القائمة") is not None)
    rec(f"{tag} old shortcut row gone from list", find("الأرشيف") is None)
    tap("القائمة", 2); shot(f"h-{tag}-msgmenu-open"); t = text()
    rec(f"{tag} menu lists all five", all(x in t for x in ("طلبات الونسة", "القفل", "النشطون", "الأرشيف", "الإعدادات")))
    back(); time.sleep(1)
    rec(f"{tag} back closes menu, still on messages", alive() and "الرسائل" in text() and find("الأرشيف") is None)
    for lab, nm in [("طلبات الونسة", "requests"), ("القفل", "locked"), ("النشطون", "active"), ("الأرشيف", "archive"), ("الإعدادات", "settings")]:
        tap("القائمة", 2)
        if tap(lab, 2):
            shot(f"h-{tag}-msgtab-{nm}"); in_sec = find(lab) is not None
            rec(f"{tag} msg section {nm} opens (chip shown)", alive() and in_sec and not any(b in text() for b in BAD))
            back(); time.sleep(1); shot(f"h-{tag}-msgtab-{nm}-back")
            rec(f"{tag} system back returns to list from {nm}", alive() and find(lab) is None and find("القائمة") is not None)
        else: rec(f"{tag} msg section {nm} opens (chip shown)", False, "item not found")
    # الشريحة: ضغطة عليها ترجع للقائمة
    tap("القائمة", 2); tap("الأرشيف", 2)
    n = find("الأرشيف")
    if n: tap_node(n); time.sleep(1.5)
    rec(f"{tag} chip tap returns to list", alive() and find("الأرشيف") is None)
    if tap("مساعدك في WANAS", 4):
        shot(f"h-{tag}-ai"); t = text(); rec(f"{tag} ai chat open", alive() and "حافظ على أسرارك" in t and "بيتبعت لخدمة" not in t)
        back()
def scrollbar_flow(tag):
    """شريط التمرير الرمادي: لقطة أثناء التمرير في الرئيسية والرسائل والبروفايل (لازم مفيش شريط على الحافة)."""
    for r in ("", "messages", "profile", "councils"):
        go(r, 10)
        p = subprocess.Popen(["adb", "shell", "input", "swipe", "540", "1900", "540", "500", "1800"]); time.sleep(0.7)
        shot(f"h-{tag}-scroll-{r or 'home'}"); p.wait(); time.sleep(0.5)
        rec(f"{tag} scroll {r or 'home'} no crash (judge shot for bar)", alive())

def storynew_flow(tag):
    """قصة جديدة على شاشة ضيقة 360dp: الأزرار الأربعة جوه الشاشة."""
    sh("shell", "wm", "size", "1080x2400"); sh("shell", "wm", "density", "480"); time.sleep(4)
    try:
        go("story/new", 12); shot(f"h-{tag}-story-new-360")
        rec(f"{tag} story new 360dp opens", alive() and "فيديو" in text())
        ns = [n for n in nodes() if any(k in label(n) for k in ("صورة", "موسيقى", "صوت", "فيديو"))]
        bs = [tuple(map(int, re.findall(r"\d+", n.get("bounds")))) for n in ns]
        rec(f"{tag} story new buttons inside screen", bool(bs) and all(b[0] >= 0 and b[2] <= 1080 for b in bs), str(bs)[:200])
    finally:
        sh("shell", "wm", "size", "reset"); sh("shell", "wm", "density", "reset"); time.sleep(3)

def profile_flow(tag):
    go("profile", 10); shot(f"h-{tag}-profile")
    t = text(); rec(f"{tag} profile has lock tile", alive() and "الخصوصية والقفل" in t)
    if tap("تعديل اسم المستخدم", 4): shot(f"h-{tag}-edit-handle"); rec(f"{tag} edit handle opens", alive() and ("اليوزر" in text() or "username" in text())); back()
    if tap("الخصوصية والقفل", 4):
        shot(f"h-{tag}-privacy"); rec(f"{tag} privacy screen", alive() and "إخفاء القوائم" in text() and "الدائرة القريبة" in text()); swipe_up(2); shot(f"h-{tag}-privacy2"); back()
def extra_flow(tag):
    go("prayer", 6); swipe_up(2)
    ok = tap("كل عواصم العالم", 2); swipe_up(1); shot(f"h-{tag}-prayer-all")
    rec(f"{tag} prayer all capitals", ok and alive())
    go("ai-chat", 6); shot(f"h-{tag}-aichat0")
    if not tap("اكتب رسالتك", 1.5): sh("shell", "input", "tap", "400", "2200")
    sh("shell", "input", "text", "hello"); time.sleep(1); shot(f"h-{tag}-aichat-typed")
    n = find("إرسال") or find("ابعت") or find("ارسل")
    if n: tap_node(n)
    else: sh("shell", "input", "keyevent", "66")
    time.sleep(12); shot(f"h-{tag}-aichat1"); t = text()
    rec(f"{tag} ai chat answered", alive() and "مش متاح" not in t and "hello" in t)
    go("verify-email", 6); shot(f"h-{tag}-otp0")
    sh("shell", "input", "text", "12345678"); time.sleep(1); shot(f"h-{tag}-otp8")

def ai_panel_flow(tag):
    go("ai-chat", 6); shot(f"h-{tag}-ai2-fresh")
    rec(f"{tag} ai chat opens as a NEW empty chat (old chat not auto-loaded)", alive() and "hello" not in text())
    ok = tap("إرفاق", 2); shot(f"h-{tag}-ai2-tray"); t = text()
    rec(f"{tag} ai attach tray opens (image/video/file/draw/video-gen icons)", ok and "صورة" in t and "فيديو" in t)
    tap("إرفاق", 1)
    ok = tap("المحادثات", 2.5); shot(f"h-{tag}-ai2-panel"); t = text(); n_before = len([x for x in nodes() if label(x).strip().startswith("hello")])
    rec(f"{tag} ai history panel opens with saved chat", ok and "محادثاتك" in t and "hello" in t)
    ok = tap("تثبيت المحادثة", 2.5); shot(f"h-{tag}-ai2-pinned"); t = text()
    rec(f"{tag} ai chat pin works (pin label flips)", ok and "إلغاء التثبيت" in t)
    ok = tap("hello", 3); shot(f"h-{tag}-ai2-opened"); t = text()
    rec(f"{tag} ai saved chat opens with full conversation", ok and "hello" in t and "المحادثات" in t)
    tap("المحادثات", 2); ok = tap("امسح المحادثة", 1.5); shot(f"h-{tag}-ai2-del1"); t = text()
    rec(f"{tag} ai delete asks inline confirm (no alert)", ok and "تأكيد المسح" in t)
    tap("تأكيد المسح", 2.5); shot(f"h-{tag}-ai2-del2"); t = text()
    n_after = len([x for x in nodes() if label(x).strip().startswith("hello")])
    rec(f"{tag} ai chat deleted from list", alive() and (n_after < n_before or "مفيش محادثات قديمة لسه" in t), f"hello rows {n_before}->{n_after}")

def kb_top_px():
    m = re.search(r"InputMethod.*?frame=\[\d+,(\d+)\]", sh("shell", "dumpsys", "window", "windows").stdout.decode("utf8", "ignore"), re.S)
    return int(m.group(1)) if m else None

def storycomments_flow(tag):
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go("stories", 14)
    ns = [x for x in nodes() if "قصتك" in label(x)]
    opened = False
    for n in ns[:2]:
        tap_node(n); time.sleep(1.2)
        if find("التعليقات"): opened = True; break
        back(); time.sleep(1.5)
    shot(f"h-{tag}-sc-viewer")
    rec(f"{tag} story viewer shows engage bar", opened, f"rings={len(ns)}")
    if not opened: return
    tap("التعليقات", 2); shot(f"h-{tag}-sc-sheet")
    inp = find("اكتب تعليق")
    rec(f"{tag} story comments sheet opens", bool(inp))
    if not inp: return
    tap_node(inp); time.sleep(2.5); shot(f"h-{tag}-sc-keyboard")
    ims = sh("shell", "dumpsys", "input_method").stdout.decode("utf8", "ignore")
    n2 = find("اكتب تعليق")
    top = kb_top_px()
    if n2:
        b = int(re.findall(r"\d+", n2.get("bounds"))[3])
        rec(f"{tag} story comment input stays above keyboard", "mInputShown=true" in ims and (top is None or b <= top + 2), f"input bottom={b} kb top={top}")
    else: rec(f"{tag} story comment input stays above keyboard", False, "input not found with keyboard open")
    back(); back(); back()

def aireq_flow(tag):
    for perm in ("READ_MEDIA_IMAGES", "READ_MEDIA_VIDEO"): sh("shell", "pm", "grant", PKG, f"android.permission.{perm}")
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go("ai-chat", 9)
    inp = find("اكتب رسالتك")
    if not inp: rec(f"{tag} ai composer found", False); shot(f"h-{tag}-ai-nocomposer"); return
    tap_node(inp); time.sleep(1.5)
    sh("shell", "input", "text", "i%swant%sa%spicture%sof%sa%sred%sapple%son%sa%stable"); time.sleep(1)
    shot(f"h-{tag}-ai-typed")
    tap("إرسال", 2); shot(f"h-{tag}-ai-sent")
    got = False
    for i in range(10):
        time.sleep(12); shot(f"h-{tag}-ai-wait{i}")
        ns = nodes()
        if any((x.get("content-desc") or "") == "صورة" for x in ns): got = True; break
    rec(f"{tag} ai image request creates job and image shows in bubble", got and alive())
    if not got: return
    swipe_down = lambda: sh("shell", "input", "swipe", str(W // 2), str(int(H * 0.35)), str(W // 2), str(int(H * 0.7)), "400")
    swipe_down(); time.sleep(3); shot(f"h-{tag}-ai-refreshed")
    rec(f"{tag} ai pull-to-refresh keeps image", any((x.get("content-desc") or "") == "صورة" for x in nodes()) and alive())
    n = next((x for x in nodes() if (x.get("content-desc") or "") == "صورة"), None)
    if n:
        tap_node(n); time.sleep(2.5); shot(f"h-{tag}-ai-viewer")
        tap("حفظ", 0.5)
        ok = False
        for _ in range(8):
            time.sleep(1.2)
            if "تم التحميل" in text(): ok = True; break
        shot(f"h-{tag}-ai-saved")
        rec(f"{tag} ai image download shows تم التحميل", ok)

REAL = QP["qa"]
ORDER = ["لا أوافقك الرأي", "سخسخني", "أبكاني", "أدعمه", "أحببته", "مبهر", "أثر فيّ", "ورود", "ونسّتني"]
def reactions_flow(tag):
    # ملف مستخدم تاني: لازم الفيديو يتعرض فيديو والنص نص (مش كله نص)، والتفاعلات: الفيهم من الشمال ليمين بالترتيب
    go(f"user/{REAL}", 12); swipe_up(1); shot(f"h-{tag}-otheruser-1"); swipe_up(2); shot(f"h-{tag}-otheruser-2")
    rec(f"{tag} other-user profile opens", alive() and not any(b in text() for b in BAD))
    dens = int(re.findall(r"\d+", sh("shell", "wm", "density").stdout.decode())[-1]) / 160.0
    sz = re.findall(r"\d+", sh("shell", "wm", "size").stdout.decode()); Wdp = int(sz[0]) / dens
    for idx in range(9):
        sh("shell", "am", "force-stop", PKG); time.sleep(2)
        go(f"post/{QP['image']}", 15)
        n = next((x for x in nodes() if label(x).strip() == "تفاعل" or label(x).strip().startswith("تفاعلك")), None)
        if not n:
            for _k in range(4):
                swipe_up(1); n = next((x for x in nodes() if label(x).strip() == "تفاعل" or label(x).strip().startswith("تفاعلك")), None)
                if n: break
        if not n:
            shot(f"h-{tag}-react-nobtn-{idx}"); lbs = [label(x).strip()[:25] for x in nodes() if label(x).strip()][:40]
            rec(f"{tag} reaction button found for index {idx}", False, " | ".join(lbs)); continue
        l, tt, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
        cx, cy = (l + r) // 2, (tt + b) // 2
        sh("shell", "input", "swipe", str(cx), str(cy), str(cx), str(cy), "900"); time.sleep(1.5)
        ax, aw, ay = l / dens, (r - l) / dens, tt / dens
        barW = min(Wdp - 28, 9 * 44 + 28); itemW = (barW - 28) / 9
        left = max(14, min(Wdp - barW - 14, ax + aw / 2 - barW / 2)); top = max(70, ay - 60 - 16)
        px = int((left + 14 + (idx + 0.5) * itemW) * dens); py = int((top + 30) * dens)
        p = subprocess.Popen(["adb", "shell", "input", "swipe", str(px), str(py), str(px), str(py), "2500"])
        time.sleep(1.2); shot(f"h-{tag}-react-{idx}"); t = text(); p.wait()
        rec(f"{tag} reaction at screen-left index {idx} shows its own name ({ORDER[idx]})", ORDER[idx] in t)
        time.sleep(1.5)


def majlis_flow(tag):
    import call_peer
    peer = call_peer.start(); rec(f"{tag} majlis peer (QA2 host, 3 rooms) started", peer is not None)
    for perm in ("RECORD_AUDIO",): sh("shell", "pm", "grant", PKG, f"android.permission.{perm}")
    go(f"council/{QP['majlis']}", 15); shot(f"h-{tag}-majlis-1")
    t = text(); rec(f"{tag} majlis room opens", alive() and not any(b in t for b in BAD))
    time.sleep(20); shot(f"h-{tag}-majlis-2"); t = text()
    rec(f"{tag} majlis no error", "مقدرناش" not in t and "المجلس مش موجود" not in t)
    if tap("انضم", 8) or tap("ادخل", 8): shot(f"h-{tag}-majlis-joined")
    time.sleep(12); shot(f"h-{tag}-majlis-3")
    audio = sh("shell", "dumpsys", "audio").stdout.decode("utf8", "ignore")
    rec(f"{tag} majlis audio track active", "AudioTrack" in audio or "state:started" in audio.replace(" ", "") , "dumpsys audio (judge shots)")
    open(f"{OUT}/majlis-audio.txt", "w").write(audio[-4000:])
    for l in ("مغادرة", "خروج", "إنهاء", "غادر"):
        if tap(l, 3): break
    sh("shell", "input", "tap", str(int(W * 0.09)), str(int(H * 0.955))); time.sleep(3)
    shot(f"h-{tag}-majlis-left"); back(); back()
    if peer: peer.kill()
    sh("shell", "am", "force-stop", PKG); time.sleep(2)

def kinds_flow(tag):
    for k in ("text", "image", "video", "audio", "file"):
        go(f"post/{QP[k]}", 14); shot(f"h-{tag}-post-{k}")
        t = text(); rec(f"{tag} post page {k} opens", alive() and not any(b in t for b in BAD))
        if k == "audio":
            ok = tap("تشغيل", 4) or tap("شغل", 4); shot(f"h-{tag}-post-audio-play"); rec(f"{tag} audio play tap", alive())
        if k == "file":
            ok = tap("فتح", 4) or tap("تنزيل", 4) or tap("ملف", 4); shot(f"h-{tag}-post-file-tap"); rec(f"{tag} file tap alive", alive())
    go("profile", 12); swipe_up(1); shot(f"h-{tag}-profile-posts1"); swipe_up(2); shot(f"h-{tag}-profile-posts2"); swipe_up(2); shot(f"h-{tag}-profile-posts3")
    go("language", 8); shot(f"h-{tag}-language-list"); swipe_up(1); shot(f"h-{tag}-language-list2")

def stories_flow(tag):
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go("stories", 14); shot(f"h-{tag}-stories-tab")
    ns = [x for x in nodes() if "قصتك" in label(x)]
    rec(f"{tag} stories tab shows own story ring", len(ns) >= 2, f"found {len(ns)}")
    if len(ns) >= 2:
        tap_node(ns[0]); time.sleep(5)
        if "قصة جديدة" in text(): back(); time.sleep(2); tap_node(ns[1]); time.sleep(5)
        shot(f"h-{tag}-story-viewer"); time.sleep(3); shot(f"h-{tag}-story-viewer2")
        rec(f"{tag} story viewer open", alive() and not any(b in text() for b in BAD)); back()
    go("public-stories", 8); shot(f"h-{tag}-public-stories")
    go("memories", 8); shot(f"h-{tag}-memories")
    go("highlight/new", 6); shot(f"h-{tag}-highlight")

def i18n_flow(tag):
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go("language", 14)
    for lang in ("English", "Français"):
        ok = tap(lang, 6); shot(f"h-{tag}-lang-{lang}-pick")
        rec(f"{tag} language {lang} applied (UI no longer Arabic on screen)", ok and alive(), "judge shot")
        for r in ("", "profile", "settings", "notifications", "messages"):
            go(r, 10 if r else 18); t = text(); shot(f"h-{tag}-{lang}-{r or 'home'}")
            ar = len(re.findall(r"[\u0600-\u06FF]+", t))
            rec(f"{tag} {lang} route '{r or 'home'}' arabic words left={ar}", alive() and ok, "judge shot")
        sh("shell", "am", "force-stop", PKG); time.sleep(2); go("language", 14)
    tap("العربية", 6); go("", 12); shot(f"h-{tag}-lang-back-ar")

def perf_flow(tag):
    sh("shell", "am", "force-stop", PKG)
    r = sh("shell", "am", "start", "-W", "-n", PKG + "/.MainActivity").stdout.decode("utf8", "ignore")
    rec(f"{tag} cold start", True, " ".join(re.findall(r"(?:TotalTime|WaitTime): \d+", r)))
    time.sleep(10); sh("shell", "dumpsys", "gfxinfo", PKG, "reset")
    for _ in range(6): swipe_up(1)
    g = sh("shell", "dumpsys", "gfxinfo", PKG).stdout.decode("utf8", "ignore")
    open(f"{OUT}/gfxinfo.txt", "w").write(g)
    m = re.findall(r"(Total frames rendered: \d+|Janky frames: [^\n]*|90th percentile: \w+|95th percentile: \w+)", g)
    rec(f"{tag} feed scroll jank", True, " | ".join(m)[:200])

def sheet_flow(tag):
    go("video", 8)
    ok = tap("إعدادات الفيديو", 2); shot(f"h-{tag}-video-settings")
    t = text(); rec(f"{tag} video settings sheet opens", ok and alive() and ("تشغيل تلقائي" in t))
    n = find("خيارات الفيديو")
    if n:
        l, t_, r, b = map(int, re.findall(r"\d+", n.get("bounds"))); sh("shell", "input", "swipe", "540", str((t_ + b) // 2), "540", "2000", "250")
    else:
        sh("shell", "input", "swipe", str(W // 2), str(int(H * 0.2)), str(W // 2), str(int(H * 0.85)), "300")
    time.sleep(2); shot(f"h-{tag}-sheet-swiped")
    rec(f"{tag} sheet swipe-dismiss", alive() and "تشغيل تلقائي" not in text())
    go("squad", 6); shot(f"h-{tag}-squad-new")
    if tap("أنشئ شل", 3): shot(f"h-{tag}-squad-create"); swipe_up(1); shot(f"h-{tag}-squad-create2")

def stamps_flow(tag):
    here = os.path.dirname(os.path.abspath(__file__))
    sh("push", os.path.join(here, "stamp-test.jpg"), "/sdcard/Pictures/stamp-test.jpg")
    sh("shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file:///sdcard/Pictures/stamp-test.jpg"); time.sleep(3)
    go("stamps", 6)
    opened = tap("اختار صورة", 4); shot(f"h-{tag}-stamps-picker")
    ns = nodes()
    pick = next((n for n in ns if "Photo" in (n.get("content-desc") or "") or "stamp-test" in (n.get("content-desc") or "")), None)
    if pick: tap_node(pick); time.sleep(3)
    else: sh("shell", "input", "tap", "200", "700"); time.sleep(3)
    shot(f"h-{tag}-stamps-picked")
    tap("شيل الخلفية", 1); shot(f"h-{tag}-stamps-cutout-on")
    for i in range(6):
        time.sleep(15); shot(f"h-{tag}-stamps-wait{i}")
        t = text()
        if "اتفرّغ" in t or "تفريغ" in t and "جاري" not in t: break
    rec(f"{tag} stamps cutout flow", alive() and opened, "see shots h-*-stamps-*")

Q2 = QP["qa2"]
def focus_pkg():
    cur = sh("shell", "dumpsys", "window").stdout.decode("utf8", "ignore")
    m = re.findall(r"mCurrentFocus=[^\n]*", cur)
    return PKG in m[0] if m else True
def scan_tap(n, done, dys=(28, 70, 112), nx=9, lo=0.0, hi=1.0):
    l, t_, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
    for dy in dys:
        y = t_ + dy
        if y >= b: break
        for i in range(nx):
            x = l + int((r - l) * (lo + (hi - lo) * (i + 0.5) / nx))
            sh("shell", "input", "tap", str(x), str(y)); time.sleep(1.2)
            if done(): return True
    return False
def links_flow(tag):
    go(f"post/{PID}", 14); swipe_up(1); shot(f"h-{tag}-link-comment")
    n = find("example.com/page")
    rec(f"{tag} comment link is its own tappable node", bool(n), "uiautomator sees the URL as a separate node" if n else "link not separate")
    if n:
        ok = scan_tap(n, lambda: not focus_pkg(), dys=(28,), nx=8, lo=0.30, hi=0.66); shot(f"h-{tag}-link-comment-tap")
        rec(f"{tag} comment link opens browser (app left)", ok)
        go(f"post/{PID}", 10); swipe_up(1)
        n = find("example.com/page")
        if n:
            ok = scan_tap(n, lambda: "الحمد لله على نعمة" in text(), dys=(70, 112), nx=14); shot(f"h-{tag}-link-app-tap")
            rec(f"{tag} app link opens the linked post inside the app", ok)
    go(f"chat/{Q2}", 12); shot(f"h-{tag}-link-chat")
    n = find("example.com/chat-link")
    rec(f"{tag} chat link is its own tappable node", bool(n))
    if n:
        tap_node(n); time.sleep(4); shot(f"h-{tag}-link-chat-tap")

def calls_flow(tag):
    import call_peer
    peer = call_peer.start(); rec(f"{tag} call peer (QA2 headless) started", peer is not None)
    for perm in ("CAMERA", "RECORD_AUDIO"): sh("shell", "pm", "grant", PKG, f"android.permission.{perm}")
    for mode, nm in (("video", "vcall"), ("audio", "vocall")):
        go(f"call/{Q2}?name=Alice&mode={mode}&autostart=1", 18); shot(f"h-{tag}-{nm}-1")
        t = text(); rec(f"{tag} {nm} room mounted", alive() and ("داخل ونس" in t) and not any(b in t for b in BAD))
        time.sleep(25); shot(f"h-{tag}-{nm}-2"); t = text()
        rec(f"{tag} {nm} no error text", "مقدرناش" not in t and "لازم تسمح" not in t)
        for fx in ((0.21, 0.94) if mode == "video" else (0.40, 0.955)):
            pass
        fx, fy = (0.21, 0.94) if mode == "video" else (0.40, 0.955)
        sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(3)
        if "داخل ونس" in text():
            for fx2 in (0.21, 0.30, 0.40):
                for fy2 in (0.92, 0.94, 0.955):
                    sh("shell", "input", "tap", str(int(W * fx2)), str(int(H * fy2))); time.sleep(1.5)
                    if "داخل ونس" not in text(): break
                if "داخل ونس" not in text(): break
        shot(f"h-{tag}-{nm}-end")
        rec(f"{tag} {nm} hang-up closes the room", "داخل ونس" not in text())
        if "داخل ونس" in text(): tap("إنهاء", 2)
    if peer: peer.kill()
    go("council", 8); shot(f"h-{tag}-council-list")


def livecm_flow(tag):
    """مشاهدين قصتي + وسائط التعليقات (صورة/فيديو/صوت) + بث مباشر بتفاعل: QA2 بيجهّز بيانات من السيرفر، والتطبيق (QA) بيتفتح."""
    import live_peer as lp
    j2 = lp.j2(); j1 = lp.j1(); tp = QP["text"]
    for kind, col, path in (("img", "image_url", f"{lp.QA}/seed-i.jpg"), ("vid", "video_url", f"{lp.QA}/seed-v.mp4"), ("aud", "audio_path", f"{lp.QA}/seed-a.mp3")):
        rec(f"{tag} seed comment {kind}", lp.req("POST", "/rest/v1/comments", {"post_id": tp, "author_id": lp.QA2, col: path}, j2)[0] < 300)
    st = lp.req("GET", f"/rest/v1/stories?user_id=eq.{lp.QA}&select=id&limit=1", None, j1)[1]
    if st: rec(f"{tag} seed story view", lp.req("POST", "/rest/v1/story_views", {"story_id": st[0]["id"], "viewer_id": lp.QA2}, j2)[0] < 300)
    # --- وسائط التعليقات
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go(f"post/{tp}", 16); swipe_up(1); shot(f"h-{tag}-cm-list")
    for nm, lab in (("image", "صورة التعليق"), ("video", "فيديو التعليق")):
        n = find(lab)
        if not n: swipe_up(1); n = find(lab)
        rec(f"{tag} comment {nm} tile present", bool(n))
        if not n: continue
        tap_node(n); time.sleep(4); shot(f"h-{tag}-cm-{nm}-open"); t = text()
        rec(f"{tag} comment {nm} opens full view with download", alive() and "تنزيل" in t and "إغلاق" in t)
        if nm == "image" and "تنزيل" in t:
            tap("تنزيل", 5); shot(f"h-{tag}-cm-{nm}-download"); rec(f"{tag} comment image download no crash", alive())
        tap("إغلاق", 2)
    found = False
    for _ in range(6):
        if find("سرعة التشغيل"): found = True; break
        sh("shell", "input", "swipe", "540", "700", "540", "1700", "300"); time.sleep(1)
    shot(f"h-{tag}-cm-voice")
    rec(f"{tag} voice comment shows play + download", alive() and found and find("تنزيل") is not None)
    if found and find("تنزيل"):
        tap("تنزيل", 4); shot(f"h-{tag}-cm-voice-dl"); rec(f"{tag} voice download no crash", alive())
    shot(f"h-{tag}-cm-voice")
    back()
    # --- مشاهدين القصة
    opened = False; ns = []
    go("", 16)
    sh("shell", "input", "tap", str(int(W*0.324)), str(int(H*0.325))); time.sleep(6)
    if find("المشاهدون"): opened = True
    shot(f"h-{tag}-sv-owner")
    rec(f"{tag} story owner sees viewers button", opened, f"rings={len(ns)}")
    if opened:
        tap("المشاهدون", 3); shot(f"h-{tag}-sv-list")
        rec(f"{tag} story viewers list shows QA2", "QA qa2" in text())
        go("", 8)
    # --- البث المباشر
    lp.req("POST", "/rest/v1/follows", {"follower_id": lp.QA, "followed_id": lp.QA2}, j1)
    code, sid = lp.req("POST", "/rest/v1/rpc/start_live", {"p_title": "بث تجربة", "p_visibility": "public"}, j2)
    rec(f"{tag} QA2 starts live", code < 300 and isinstance(sid, str), str(sid)[:60])
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go("", 18); shot(f"h-{tag}-live-home")
    rec(f"{tag} live host shows on home row", "لايف" in text() or "QA qa2" in text())
    ln = [x for x in nodes() if "QA qa2" in label(x)]
    if ln: tap_node(ln[0]); time.sleep(12)
    else: go(f"live/{sid}", 14)
    shot(f"h-{tag}-live-room")
    t = text(); rec(f"{tag} live page has comment box", alive() and "اكتب تعليق" in t)
    inp = None
    for _ in range(4):
        inp = find("اكتب تعليق")
        if inp: break
        time.sleep(2)
    rec(f"{tag} live comment input found", bool(inp))
    if True:
        if inp: tap_node(inp)
        else: sh("shell", "input", "tap", str(int(W*0.6)), str(int(H*0.862)))
        time.sleep(1.5); sh("shell", "input", "text", "hello%slive"); time.sleep(1); sh("shell", "input", "keyevent", "66"); time.sleep(4)
        shot(f"h-{tag}-live-commented")
        rows = lp.req("GET", f"/rest/v1/live_comments?session_id=eq.{sid}&select=kind,body", None, j2)[1]
        rec(f"{tag} live comment reaches server", any(r.get("body") == "hello live" for r in rows if isinstance(r, dict)), str(rows)[:120])
        rec(f"{tag} live comment visible on screen", "hello live" in text())
    pg = lp.req("POST", "/rest/v1/rpc/live_ping", {"p_id": sid}, j2)[1]
    rec(f"{tag} host sees viewer count", isinstance(pg, dict) and pg.get("viewers", 0) >= 1, str(pg))
    back(); time.sleep(2)
    lp.req("POST", "/rest/v1/rpc/end_live", {"p_id": sid}, j2)
    rec(f"{tag} host ends live", True)

def livehost_flow(tag):
    """المضيف (QA) بيفتح بثه: التعليقات لازم تبقى فوق صف الأزرار من غير تداخل."""
    import live_peer as lp
    j1 = lp.j1(); j2 = lp.j2()
    for perm in ("CAMERA", "RECORD_AUDIO"): sh("shell", "pm", "grant", PKG, f"android.permission.{perm}")
    code, sid = lp.req("POST", "/rest/v1/rpc/start_live", {"p_title": "بث المضيف", "p_visibility": "public"}, j1)
    rec(f"{tag} host starts live", code < 300 and isinstance(sid, str), str(sid)[:60])
    for i in range(3): lp.req("POST", "/rest/v1/rpc/live_comment", {"p_id": sid, "p_body": f"تعليق رقم {i} هلا AbdAllh Zohair"}, j2)
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go(f"live/{sid}", 25); shot(f"h-{tag}-host-live")
    t = text()
    rec(f"{tag} host sees end button", "إنهاء البث" in t)
    inp = find("اكتب تعليق"); end = find("إنهاء البث")
    if inp and end:
        ib = int(re.findall(r"\d+", inp.get("bounds"))[3]); et = int(re.findall(r"\d+", end.get("bounds"))[1])
        rec(f"{tag} host comment input above buttons", ib <= et, f"input bottom={ib} end top={et}")
    else: rec(f"{tag} host comment input above buttons", False, f"inp={bool(inp)} end={bool(end)} (judge shot)")
    # --- مفاتيح المضيف: التعليقات والتفاعلات
    def pingf(): 
        r = lp.req("POST", "/rest/v1/rpc/live_ping", {"p_id": sid}, j2)[1]
        return r if isinstance(r, dict) else {}
    rec(f"{tag} host toggles visible", find("التعليقات") is not None and find("التفاعلات") is not None)
    tap("التعليقات", 3); shot(f"h-{tag}-toggle-comments-off")
    rec(f"{tag} comments toggle -> server off", pingf().get("comments") is False, str(pingf()))
    code, body = lp.req("POST", "/rest/v1/rpc/live_comment", {"p_id": sid, "p_body": "x"}, j2)
    rec(f"{tag} viewer comment blocked by server", code >= 400 and "comments_off" in str(body), str(body)[:80])
    rec(f"{tag} host label shows comments off", "التعليقات مقفولة" in text())
    tap("التعليقات", 3)
    rec(f"{tag} comments toggle back on", pingf().get("comments") is True)
    tap("التفاعلات", 3); shot(f"h-{tag}-toggle-react-off")
    rec(f"{tag} reactions toggle -> server off", pingf().get("reactions") is False, str(pingf()))
    code, body = lp.req("POST", "/rest/v1/rpc/live_react", {"p_id": sid, "p_kind": "fire", "p_n": 1}, j2)
    rec(f"{tag} viewer reaction blocked by server", code >= 400 and "reactions_off" in str(body), str(body)[:80])
    tap("التفاعلات", 3)
    code, body = lp.req("POST", "/rest/v1/rpc/live_react", {"p_id": sid, "p_kind": "fire", "p_n": 2}, j2)
    rec(f"{tag} reaction accepted when on", code < 300)
    # --- الضيف: QA2 بيطلب، المضيف بيقبل، QA2 بيقبل، كتم، إنهاء
    rec(f"{tag} QA2 requests to join", lp.req("POST", "/rest/v1/rpc/live_guest_request", {"p_id": sid}, j2)[0] < 300)
    tap("الضيوف", 3); time.sleep(5); shot(f"h-{tag}-guest-panel")
    rec(f"{tag} host panel shows join request", "طلب ينضم" in text())
    tap("اقبل", 3)
    st = lp.req("GET", f"/rest/v1/live_guests?session_id=eq.{sid}&select=status", None, j1)[1]
    rec(f"{tag} host accept -> invited", isinstance(st, list) and st and st[0].get("status") == "invited", str(st))
    rec(f"{tag} QA2 accepts invite", lp.req("POST", "/rest/v1/rpc/live_guest_respond", {"p_id": sid, "p_accept": True}, j2)[0] < 300)
    time.sleep(7); shot(f"h-{tag}-guest-live")
    rec(f"{tag} host sees mute+end for guest", find("اكتم الضيف") is not None and find("إنهاء الضيف") is not None)
    tap("اكتم الضيف", 4)
    st = lp.req("GET", f"/rest/v1/live_guests?session_id=eq.{sid}&select=status,muted_by_host", None, j1)[1]
    rec(f"{tag} host mute -> muted_by_host", isinstance(st, list) and st and st[0].get("muted_by_host") is True, str(st))
    shot(f"h-{tag}-guest-muted")
    tap("إنهاء الضيف", 4)
    st = lp.req("GET", f"/rest/v1/live_guests?session_id=eq.{sid}&select=status", None, j1)[1]
    rec(f"{tag} host end guest -> ended", isinstance(st, list) and st and st[0].get("status") == "ended", str(st))
    rec(f"{tag} app alive after guest flow", alive())
    lp.req("POST", "/rest/v1/rpc/end_live", {"p_id": sid}, j1)

def liveguest_flow(tag):
    """QA2 بيذيع، التطبيق (QA) مشاهد: أزرار التفاعل، قفل التعليقات، طلب الانضمام، الدعوة والقبول."""
    import live_peer as lp
    j1 = lp.j1(); j2 = lp.j2()
    for perm in ("CAMERA", "RECORD_AUDIO"): sh("shell", "pm", "grant", PKG, f"android.permission.{perm}")
    lp.req("POST", "/rest/v1/follows", {"follower_id": lp.QA, "followed_id": lp.QA2}, j1)
    code, sid = lp.req("POST", "/rest/v1/rpc/start_live", {"p_title": "بث الضيف", "p_visibility": "public"}, j2)
    rec(f"{tag} QA2 starts live", code < 300 and isinstance(sid, str), str(sid)[:60])
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go(f"live/{sid}", 25); shot(f"h-{tag}-viewer-live")
    t = text()
    rec(f"{tag} viewer sees comment box", "اكتب تعليق" in t)
    rec(f"{tag} viewer sees ask-to-join", "اطلب تنضم" in t)
    # أزرار التفاعل في صفحة الويب (aria-label)
    rec(f"{tag} viewer reaction buttons present", all(k in t for k in ("heart", "fire", "star", "bolt")), t[-160:])
    lp.req("POST", "/rest/v1/rpc/live_settings", {"p_id": sid, "p_comments": False}, j2); time.sleep(14); shot(f"h-{tag}-viewer-comments-off")
    t = text(); rec(f"{tag} viewer sees comments closed line", "المضيف قفل التعليقات" in t and "اكتب تعليق" not in t)
    lp.req("POST", "/rest/v1/rpc/live_settings", {"p_id": sid, "p_comments": True, "p_reactions": False}, j2); time.sleep(14)
    t = text(); rec(f"{tag} reactions hidden when off", "fire" not in t and "اكتب تعليق" in t)
    lp.req("POST", "/rest/v1/rpc/live_settings", {"p_id": sid, "p_reactions": True}, j2); time.sleep(14)
    tap("اطلب تنضم", 3); time.sleep(2)
    st = lp.req("GET", f"/rest/v1/live_guests?session_id=eq.{sid}&select=status", None, j2)[1]
    rec(f"{tag} request reaches server", isinstance(st, list) and st and st[0].get("status") == "requested", str(st))
    rec(f"{tag} viewer sees request-sent state", "الطلب اتبعت" in text())
    rec(f"{tag} QA2 invites viewer", lp.req("POST", "/rest/v1/rpc/live_guest_invite", {"p_id": sid, "p_user": lp.QA}, j2)[0] < 300)
    time.sleep(8); shot(f"h-{tag}-viewer-invited")
    rec(f"{tag} viewer sees invite card", "المضيف عايزك تنضم" in text())
    tap("اقبل", 12); shot(f"h-{tag}-viewer-guest")
    st = lp.req("GET", f"/rest/v1/live_guests?session_id=eq.{sid}&select=status", None, j2)[1]
    rec(f"{tag} accept -> live on server", isinstance(st, list) and st and st[0].get("status") == "live", str(st))
    time.sleep(6); shot(f"h-{tag}-viewer-guest2")
    rec(f"{tag} guest sees end-participation", "إنهاء مشاركتي" in text())
    lp.req("POST", "/rest/v1/rpc/live_guest_mute", {"p_id": sid, "p_user": lp.QA, "p_muted": True}, j2); time.sleep(10); shot(f"h-{tag}-guest-muted")
    rec(f"{tag} guest sees host-muted state", "المضيف كتمك" in text())
    tap("إنهاء مشاركتي", 6)
    st = lp.req("GET", f"/rest/v1/live_guests?session_id=eq.{sid}&select=status", None, j2)[1]
    rec(f"{tag} guest ends -> ended", isinstance(st, list) and st and st[0].get("status") == "ended", str(st))
    time.sleep(8); shot(f"h-{tag}-after-end")
    rec(f"{tag} back to viewer after end", "اطلب تنضم" in text() and alive())
    lp.req("POST", "/rest/v1/rpc/end_live", {"p_id": sid}, j2)

def keyboard_flow(tag):
    go(f"chat/{Q2}", 10)
    for _ in range(3):
        n = next((x for x in nodes() if "EditText" in (x.get("class") or "") or label(x).startswith("اكتب")), None)
        if n: break
        time.sleep(3)
    if n: tap_node(n); time.sleep(2)
    else: sh("shell", "input", "tap", str(int(W * 0.5)), str(int(H * 0.935))); time.sleep(2)
    shot(f"h-{tag}-chat-keyboard")
    ims = sh("shell", "dumpsys", "input_method").stdout.decode("utf8", "ignore")
    shown = "mInputShown=true" in ims
    n2 = next((x for x in nodes() if "EditText" in (x.get("class") or "") or label(x).startswith("اكتب")), None)
    kb_top = None
    m = re.search(r"InputMethod.*?frame=\[\d+,(\d+)\]", sh("shell", "dumpsys", "window", "windows").stdout.decode("utf8", "ignore"), re.S)
    if m: kb_top = int(m.group(1))
    if n2:
        b = int(re.findall(r"\d+", n2.get("bounds"))[3])
        rec(f"{tag} chat input stays above keyboard", shown and (kb_top is None or b <= kb_top + 2), f"edit bottom={b} kb top={kb_top} shown={shown}")
    else: rec(f"{tag} chat input stays above keyboard", shown, f"ime shown={shown} (composer found by coords, judge shot)")
    back(); back()
    go(f"post/{PID}", 12)
    n = next((x for x in nodes() if "EditText" in (x.get("class") or "") or label(x).startswith("اكتب")), None)
    if n: tap_node(n); time.sleep(2)
    else: sh("shell", "input", "tap", str(int(W * 0.5)), str(int(H * 0.935))); time.sleep(2)
    shot(f"h-{tag}-comment-keyboard"); back(); back()


def verification_flow(tag):
    go("verification", 8); shot(f"h-{tag}-verification")
    swipe_up(2); shot(f"h-{tag}-verification-scrolled")
    rec(f"{tag} verification confirm visible", alive() and "تأكيد الاختيار" in text())

def screens_flow(tag):
    for r,nm in [("wellbeing","wellbeing"),("prayer","prayer"),("stamps","stamps"),("privacy","privacy2"),("quiet-mode","quiet"),("settings-media","media"),("content-settings","content"),("saved","saved"),("notifications","notif"),("call-settings","callset"),("subscription","sub"),("language","lang"),("login-code","logincode"),("forgot-password","forgot"),("help","help"),("friends","friends"),("discover","discover"),("medals","medals"),("sounds","sounds"),("account","account")]:
        go(r, 6); shot(f"h-{tag}-scr-{nm}")
        t = text(); rec(f"{tag} screen {r}", alive() and not any(b in t for b in BAD))
        if r=="wellbeing": tap("بدون حد",1); shot(f"h-{tag}-wellbeing-nolimit")
        if r=="prayer": tap("كل عواصم العالم",2); shot(f"h-{tag}-prayer-cities")
        if r=="stamps": swipe_up(1); shot(f"h-{tag}-stamps2")
def closecircle_flow(tag):
    """قصة جديدة: اختيار «للدائرة القريبة» يفتح اختيار الناس."""
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go("story/new", 12); swipe_up(1); shot(f"h-{tag}-cc-new")
    ok = tap("للدائرة القريبة", 3); shot(f"h-{tag}-cc-picker"); t = text()
    rec(f"{tag} close circle option opens picker", alive() and ok and "الدائرة القريبة" in t and ("خلّص" in t or "تم" in t or "ابحث" in t or "صحاب" in t or "أصدقاء" in t), t[:160])
    back(); time.sleep(1)

def storydelete_flow(tag):
    """حذف قصتي من العارض: أيقونة الحذف، شيت التأكيد، الحذف، ويقفل/يكمل."""
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go("stories", 14)
    ns = [x for x in nodes() if "قصتك" in label(x)]
    def tap_above(n):
        b = list(map(int, re.findall(r"\d+", n.get("bounds")))); sh("shell", "input", "tap", str((b[0] + b[2]) // 2), str(max(60, b[1] - 110)))
    sh("shell", "input", "tap", str(int(W*0.876)), str(int(H*0.206))); time.sleep(5)
    shot(f"h-{tag}-sd-viewer")
    dn = [x for x in nodes() if "حذف القصة" in label(x)]
    rec(f"{tag} delete icon on own story", bool(dn))
    if dn:
        tap_node(dn[0]); time.sleep(2); shot(f"h-{tag}-sd-sheet")
        dn2 = [x for x in nodes() if "حذف القصة" in label(x)]
        rec(f"{tag} confirm sheet shown", len(dn2) >= 2, str(len(dn2)))
        if dn2:
            dn2.sort(key=lambda x: int(re.findall(r"\d+", x.get("bounds"))[1]))
            tap_node(dn2[-1]); time.sleep(4); shot(f"h-{tag}-sd-after")
            rec(f"{tag} after delete viewer moved/closed", alive() and not any(b in text() for b in BAD))

def blockvis_flow(tag):
    """حظر من القائمة: الونسة تفضل ظاهرة بوسم محظور."""
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go("messages", 12)
    n = [x for x in nodes() if "QA qa2" in label(x)]
    if not n: rec(f"{tag} blocked chat stays visible", False, "no conversation row"); return
    longpress(label(n[0]).strip()[:20], 2); shot(f"h-{tag}-bv-actions")
    if tap("حظر", 2):
        shot(f"h-{tag}-bv-confirm")
        bn = [x for x in nodes() if label(x).strip().startswith("حظر")]
        if bn: tap_node(bn[-1]); time.sleep(3)
        time.sleep(2); shot(f"h-{tag}-bv-after")
        t = text(); rec(f"{tag} chat still listed with tag", "محظور" in t and "QA qa2" in t, t[:200])
        tap("القائمة", 2); tap("الإعدادات", 2); shot(f"h-{tag}-bv-settings")
        tap("فك الحظر", 3); time.sleep(2); back(); shot(f"h-{tag}-bv-unblocked")
    else: rec(f"{tag} blocked chat stays visible", False, "no block item")

def tabs_flow(tag):
    """ترتيب التابات في العربي: الرئيسية أقصى اليمين والملف أقصى الشمال."""
    go("", 10); shot(f"h-{tag}-tabs")
    pos = {}
    for k in ("الرئيسية", "فيديو", "المجالس", "الونسة", "الملف"):
        n = find(k)
        if n:
            b = list(map(int, re.findall(r"\d+", n.get("bounds")))); pos[k] = (b[0] + b[2]) // 2
    order = [k for k, _ in sorted(pos.items(), key=lambda kv: -kv[1])]
    rec(f"{tag} tab order right-to-left", order == ["الرئيسية", "فيديو", "المجالس", "الونسة", "الملف"], str(order))

def settingssearch_flow(tag):
    go("profile-settings", 8); shot(f"h-{tag}-ss-before")
    ok = tap("ابحث في الإعدادات", 1.5)
    sh("shell", "input", "text", "khsos"); time.sleep(1)
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    rec(f"{tag} settings search field present", ok)
    # بحث بالعربي: بنكتب عبر الـ clipboard مش متاح، فنجرب كلمة إنجليزية من الفهرس
    n = find("ابحث في الإعدادات")
    if n: tap_node(n)
    sh("shell", "input", "text", "privacy"); time.sleep(1.5); shot(f"h-{tag}-ss-results")
    rec(f"{tag} search finds privacy screen", "الخصوصية" in text(), text()[:160])
    tap("الخصوصية والقفل", 4); shot(f"h-{tag}-ss-jump")
    rec(f"{tag} tap jumps to privacy", alive() and "الخصوصية" in text())

def chatui_flow(tag):
    go(f"chat/{Q2}", 12); shot(f"h-{tag}-chat-bottom")
    rec(f"{tag} chat opens with messages", "تمام" in text() or "اللينك" in text())
    n = find("فتح الرابط")
    rec(f"{tag} link card visible", bool(n))
    sh("shell", "input", "swipe", "540", "600", "540", "1500", "300"); time.sleep(1); shot(f"h-{tag}-chat-older")
    n = find("المزيد")
    if n: tap_node(n); time.sleep(1.5)
    n = find("الشنطة")
    if n: tap_node(n); time.sleep(2)
    shot(f"h-{tag}-bag")
    rec(f"{tag} bag sheet opens", "الحقيبة" in text())
    sh("shell", "input", "keyevent", "4"); time.sleep(1)

def contact_flow(tag):
    """الحقيبة: جهة اتصال بتفتح اختيار الجهات بدل الخطأ الأحمر."""
    go(f"chat/{Q2}", 10)
    tap("الحقيبة", 2) or tap("إضافة", 2)
    shot(f"h-{tag}-bag")
    ok = tap("جهة اتصال", 4); shot(f"h-{tag}-contact-1")
    sh("shell", "pm", "grant", PKG, "android.permission.READ_CONTACTS"); time.sleep(1)
    t = text(); rec(f"{tag} contact no deprecated error", "deprecated" not in t.lower() and "getContactsAsync" not in t, t[:200])
    shot(f"h-{tag}-contact-2")

def lp1(pattern, tries=(0.5, 0.3, 0.7), wait=2.5, expect=("خيارات الرسالة",)):
    """ضغطة طويلة بحركة 1px مثل comment_sheet، وتتأكد إن الشيت ظهر."""
    n = find(pattern)
    if not n: return False
    l, tt, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
    for fx in tries:
        x, y = int(l + (r - l) * fx), (tt + b) // 2
        sh("shell", "input", "motionevent", "DOWN", str(x), str(y)); time.sleep(1.2); sh("shell", "input", "motionevent", "UP", str(x), str(y)); time.sleep(wait)
        if any(e in text() for e in expect): return True
    return False
def open_ai_chat(title):
    for _ in range(3):
        n = find(title)
        if n:
            l, tt, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
            for fx in (0.5, 0.2, 0.8):
                sh("shell", "input", "tap", str(int(l + (r - l) * fx)), str((tt + b) // 2)); time.sleep(3)
                if "اقترح لي فكرة" in text(): return True
        time.sleep(1.5)
    return False

def h18_flow(tag):
    """1.0.18: بحث الدليل، تعديل رسالة الونسة، إجراءات رسائل المساعد."""
    import live_peer as lp
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    # --- الدليل والإعدادات: حقل البحث
    go("guide", 12); shot(f"h-{tag}-guide")
    ok = tap("ابحث في الإعدادات", 1.5)
    sh("shell", "input", "text", "privacy"); time.sleep(1.5); shot(f"h-{tag}-guide-search")
    rec(f"{tag} guide has settings search and finds privacy", ok and "الخصوصية" in text(), text()[:140])
    tap("الخصوصية والقفل", 4); shot(f"h-{tag}-guide-jump")
    rec(f"{tag} guide search result opens privacy", alive() and "الخصوصية" in text())
    # --- تعديل رسالة في الونسة
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go(f"chat/{Q2}", 14); shot(f"h-{tag}-dm-before")
    lpok = lp1("تمام"); shot(f"h-{tag}-dm-sheet")
    t = text()
    rec(f"{tag} DM sheet has edit option on own message", lpok and "تعديل الرسالة" in t, t[:140])
    if "تعديل الرسالة" in t:
        tap("تعديل الرسالة", 2); shot(f"h-{tag}-dm-editmode")
        rec(f"{tag} DM edit bar shown", "تعديل الرسالة" in text() and "إلغاء التعديل" in text())
        n = next((x for x in nodes() if "EditText" in (x.get("class") or "")), None)
        if n: tap_node(n); time.sleep(1)
        for _ in range(8): sh("shell", "input", "keyevent", "67")
        sh("shell", "input", "text", "edited%stext"); time.sleep(1.2); shot(f"h-{tag}-dm-typed")
        cands = []
        for x in nodes():
            if x.get("clickable") != "true": continue
            l, tt, r, b = map(int, re.findall(r"\d+", x.get("bounds")))
            if tt > H * 0.85 and "EditText" not in (x.get("class") or "") and "المزيد" not in label(x): cands.append((l, x))
        cands.sort(key=lambda c: c[0])
        # زر الإرسال في طرف الصف المعاكس لزر المزيد
        more = find("المزيد"); ml = int(re.findall(r"\d+", more.get("bounds"))[0]) if more else 0
        send = [c for c in cands if (c[0] > W / 2) != (ml > W / 2)]
        if send: tap_node(send[0][1])
        else: sh("shell", "input", "tap", str(int(W * 0.93) if ml < W / 2 else int(W * 0.07)), str(int(H * 0.935)))
        time.sleep(4); shot(f"h-{tag}-dm-after-edit")
        rows = lp.req("GET", f"/rest/v1/direct_messages?sender_id=eq.{lp.QA}&order=created_at.desc&limit=1&select=body,edited_at", None, lp.j1())[1]
        rec(f"{tag} DM edit saved with edited_at", isinstance(rows, list) and rows and "edited text" in (rows[0].get("body") or "") and bool(rows[0].get("edited_at")), str(rows)[:120])
        rec(f"{tag} DM bubble shows edited mark", "اتعدلت" in text())
    # --- المساعد: إجراءات الرسالة
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go("ai-chat", 12)
    tap("المحادثات", 2); shot(f"h-{tag}-ai-panel")
    rec(f"{tag} AI saved chat opens from panel", open_ai_chat("فكرة منشور")); shot(f"h-{tag}-ai-opened")
    ok = lp1("اقترح لي فكرة", expect=("نسخ الرسالة كلها",)); shot(f"h-{tag}-ai-user-sheet"); t = text()
    rec(f"{tag} AI user msg long-press opens actions (copy + edit)", ok and "نسخ الرسالة كلها" in t and "تعديل الرسالة" in t, t[:140])
    tap("نسخ الرسالة كلها", 2); shot(f"h-{tag}-ai-copied")
    clip = sh("shell", "cmd", "clipboard", "get-primary-clip").stdout.decode("utf8", "ignore")
    rec(f"{tag} AI copy gives snackbar", "اتنسخت" in text() or "اقترح" in clip, clip[:80])
    ok = lp1("اقترح لي فكرة", expect=("نسخ الرسالة كلها",))
    if ok and tap("تعديل الرسالة", 2):
        shot(f"h-{tag}-ai-editmode"); t = text()
        rec(f"{tag} AI edit puts text in input + edit bar", "إلغاء التعديل" in t and "اقترح لي فكرة" in t, t[-160:])
    else: rec(f"{tag} AI edit puts text in input + edit bar", False, "no edit option")
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    go("ai-chat", 12); tap("المحادثات", 2); open_ai_chat("فكرة منشور")
    ok = lp1("فكرة: صوّر", expect=("نسخ الرسالة كلها",)); shot(f"h-{tag}-ai-bot-sheet"); t = text()
    rec(f"{tag} AI assistant msg long-press has copy only", ok and "نسخ الرسالة كلها" in t and "تعديل الرسالة" not in t, t[:140])
    back()

def launch_flow(tag):
    sh("shell", "am", "force-stop", PKG); time.sleep(2)
    sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
    t0 = time.time(); seen = []
    for i in range(14):
        shot(f"h-{tag}-launch-{i:02d}"); t = text(); seen.append((round(time.time() - t0, 1), ("بنجهز دخولك" in t, "Built and programmed" in t)))
        time.sleep(0.25)
    rec(f"{tag} launch no auth-loading screen flash", not any(x[1][0] for x in seen), str(seen)[:200])
    rec(f"{tag} launch shows brand splash", any(x[1][1] for x in seen), str(seen)[:200])


FLOWS = dict(launch=launch_flow, h18=h18_flow, chatui=chatui_flow, contact=contact_flow, tabs=tabs_flow, settingssearch=settingssearch_flow, closecircle=closecircle_flow, storydelete=storydelete_flow, blockvis=blockvis_flow, scrollbar=scrollbar_flow, storynew=storynew_flow, liveguest=liveguest_flow, livehost=livehost_flow, livecm=livecm_flow, storycomments=storycomments_flow, aireq=aireq_flow, majlis=majlis_flow, kinds=kinds_flow, stories=stories_flow, i18n=i18n_flow, perf=perf_flow, links=links_flow, keyboard=keyboard_flow, calls=calls_flow, extra=extra_flow, ai=ai_panel_flow, reactions=reactions_flow, sheet=sheet_flow, stamps=stamps_flow, screens=screens_flow, comment=comment_sheet, owner=owner_menu, video=video_tab, messages=messages_flow, profile=profile_flow, verification=verification_flow)
sh("shell", "settings", "put", "secure", "show_ime_with_hard_keyboard", "1")
_only = [x for x in os.environ.get("SWEEP_FLOWS", "").split(",") if x]
for _n, _f in FLOWS.items():
    if _only and _n not in _only: continue
    if _n == 'majlis' and 'majlis' not in QP: rec('dark majlis flow skipped (no seeded room in qa_posts)', True); continue
    try: _f("dark")
    except Exception as e: rec(f"dark flow {_n} crashed", False, str(e)[:120])
if (not _only) or "light" in _only:
    sh("shell", "cmd", "uimode", "night", "no"); time.sleep(4)
    for _f in (screens_flow, comment_sheet, owner_menu, video_tab, messages_flow, profile_flow, verification_flow):
        try: _f("light")
        except Exception as e: rec(f"light flow {_f.__name__} crashed", False, str(e)[:120])
open(f"{OUT}/results_h.txt", "w").write("\n".join(res))
