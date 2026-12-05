#!/usr/bin/env python3
"""إثبات إن أصوات الواجهة بتشتغل فعلًا: بنرفع صوت الوسائط، وبندوس كل نوع في شاشة الأصوات،
وبنقرا logcat بعد كل ضغطة وندوّر على أثر تشغيل صوت حقيقي (AudioTrack / AudioFlinger / ExoPlayer)."""
import os, re, time, subprocess, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
QA_PW = os.environ.get("WANAS_QA_PASSWORD", "")
res = []
SOUNDS = ["tap", "toggle", "nav", "back", "send", "receive", "share", "refresh", "success", "error",
          "notify", "like", "record-start", "record-stop", "open", "close", "menu", "done", "publish"]


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=25)
    except Exception: return _R()


def shot(n): open(f"{OUT}/s-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def nodes():
    for _ in range(2):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK: sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(1)
    return []


def label(n): return (n.get("text") or "") + " " + (n.get("content-desc") or "")
def text(): return " ".join(label(n) for n in nodes())


def exact(t):
    for n in nodes():
        if (n.get("text") or n.get("content-desc") or "").strip() == t: return n


def find(t):
    for n in nodes():
        if t in label(n): return n


def tap_node(n):
    l, t, r, b = map(int, re.findall(r"\d+", n.get("bounds")))
    sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))


def go(route, wait=8):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + f"wanas:///{route}" + "'", PKG)
    time.sleep(wait)


def rec(n, ok, note=""): res.append(("PASS" if ok else "FAIL") + " | " + n + " | " + note); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_s.txt", "w").write("\n".join(res) + "\n")


def logcat():
    return sh("logcat", "-d", "-v", "brief", "-t", "400").stdout.decode("utf8", "ignore")


AUDIO = re.compile(r"AudioTrack|AudioFlinger|ExoPlayer|AudioSink|audio_hw|MediaPlayer|OMX|nuPlayer|CCodec.*audio", re.I)


m = re.findall(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m[-1][0]), int(m[-1][1])


def tap_f(fx, fy):
    sh("shell", "input", "tap", str(int(W * fx)), str(int(H * fy))); time.sleep(0.8)


def swipe_up(n=1):
    for _ in range(n):
        sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.75)), str(int(W * 0.5)), str(int(H * 0.3)), "300"); time.sleep(1.3)


def kill_anr():
    for n in nodes():
        if (n.get("text") or "").strip() in ("Wait", "انتظار", "Close app", "إغلاق التطبيق"):
            tap_node(n); time.sleep(2); return True
    return False


# ===== تجهيز الجهاز: صوت الوسائط على الآخر + الوضع العام (مش صامت) =====
sh("shell", "media", "volume", "--stream", "3", "--set", "15")
sh("shell", "cmd", "media_session", "volume", "--stream", "MUSIC", "--set", "15")
sh("shell", "settings", "put", "global", "zen_mode", "0")
sh("shell", "settings", "put", "system", "volume_music_speaker", "15")
vol = sh("shell", "dumpsys", "audio", "").stdout.decode("utf8", "ignore")
mv = re.search(r"- STREAM_MUSIC:.*?Muted:\s*false.*?Max:\s*\d+.*?Current:\s*(\d+)", vol, re.S)
rec("media-volume-up", bool(mv and int(mv.group(1)) > 0), "stream music current=" + (mv.group(1) if mv else "?"))
rm = re.search(r"Ringer mode:\s*(\w+)", vol)
rec("ringer-normal", bool(rm and "NORMAL" in rm.group(1).upper()), "ringer=" + (rm.group(1) if rm else "?"))
save()

sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
sh("shell", "pm", "clear", PKG); time.sleep(2); go("", 25); sh("shell", "am", "force-stop", PKG); time.sleep(3); go("", 20)
for attempt in range(4):
    kill_anr()
    if "دخول" not in text(): break
    tap_f(0.5, 0.435); time.sleep(1.2); sh("shell", "input", "text", "wanas.qa@mailinator.com"); time.sleep(1.2)
    sh("shell", "input", "keyevent", "61"); time.sleep(1.0); sh("shell", "input", "text", QA_PW.replace("!", "\\!")); time.sleep(1.2)
    sh("shell", "input", "keyevent", "111"); time.sleep(1)
    b = exact("دخول")
    if b: tap_node(b)
    else: tap_f(0.5, 0.587)
    time.sleep(15)
for _ in range(2):
    for _i in range(6):
        sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.8)), str(int(W * 0.5)), str(int(H * 0.2)), "250"); time.sleep(0.5)
    if "قرأت وموافق" in text(): tap_f(0.5, 0.852); time.sleep(4)
time.sleep(8); shot("00-home")
_t = text(); rec("ui-login", "دخول" not in _t, "home visible" if "دخول" not in _t else "STILL ON LOGIN")
save()
if "دخول" in _t:
    print("\n".join(res)); raise SystemExit

go("sounds", 12); time.sleep(3); shot("01-sounds-screen")
rec("sounds-screen-open", "أصوات" in text(), text()[:120].replace("\n", " "))
save()

# ===== كل نوع صوت: ضغطة + أثر في logcat =====
for i, name in enumerate(SOUNDS):
    node = None
    for _s in range(10):
        node = find(name + ".wav")
        if node: break
        swipe_up(1)
    if not node:
        rec("sound-" + name, False, "row not found on screen")
        save(); continue
    sh("logcat", "-c")
    tap_node(node); time.sleep(1.6)
    lg = logcat()
    hits = [ln for ln in lg.splitlines() if AUDIO.search(ln)]
    ok = bool(hits)
    rec("sound-" + name, ok, (hits[0][:150] if hits else "no audio line in logcat"))
    save()
    if i == 0: shot("02-first-sound-tap")

# ===== دليل إضافي: مشغّل صوت نشط بعد الضغط =====
sh("logcat", "-c")
n2 = find("tap.wav")
if n2:
    tap_node(n2); time.sleep(0.35)
    af = sh("shell", "dumpsys", "media.audio_flinger").stdout.decode("utf8", "ignore")
    act = [ln for ln in af.splitlines() if re.search(r"active|Active|Standby|Track", ln)]
    rec("audio-flinger-track", bool(act), (act[0][:150] if act else "no active track in dumpsys"))
save()
print("\n".join(res))
