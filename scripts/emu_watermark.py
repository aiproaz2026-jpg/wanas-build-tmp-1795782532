#!/usr/bin/env python3
"""فحص العلامة المائية على فيديو متحمّل فعلاً من التطبيق.
بيدخل بحساب الفحص، يفتح منشور فيديو، يضغط تنزيل، يختار الجودة، يستنى الملف،
وبعدين يسحب الملف الناتج من كاش التطبيق عشان نتأكد إن العلامة اتحرقت.
النتيجة: sweep/results_w.txt + الملف نفسه في sweep/downloaded.mp4
"""
import subprocess, time, os, re, glob, traceback, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()

PKG = "space.manus.wanas.t236350328582319"
OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
EMAIL = os.environ.get("QA_EMAIL") or "wanas.qa@mailinator.com"
PW = os.environ.get("QA_PASSWORD") or os.environ.get("WANAS_QA_PASSWORD", "")
POST = os.environ.get("WM_POST_ID", "8255d8b6-e9f8-4882-b488-3feac2287ccf")


def sh(*a, **k):
    return subprocess.run(["adb", *a], capture_output=True, **k)


def shot(n):
    open(f"{OUT}/{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)


def nodes():
    for _ in range(6):
        try:
            with anr_guard.LOCK:
                sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
                x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):] if "<?xml" in x else x).iter("node"))
        except Exception:
            with anr_guard.LOCK:
                sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(2)
    return []


def center(n):
    m = re.findall(r"\d+", n.get("bounds") or "")
    if len(m) < 4:
        return None
    l, t, r, b = map(int, m[:4])
    return (l + r) // 2, (t + b) // 2


def tap(txt):
    for n in nodes():
        for a in ("text", "content-desc", "hint"):
            if txt in (n.get(a) or ""):
                c = center(n)
                if c:
                    sh("shell", "input", "tap", str(c[0]), str(c[1]))
                    return True
    return False


def texts():
    return " ".join(((n.get("text") or "") + " " + (n.get("content-desc") or "")) for n in nodes())


def wm():
    m = re.search(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode())
    return int(m.group(1)), int(m.group(2))


W, H = wm()
res = []


def rec(name, ok, note=""):
    res.append(f"{'PASS' if ok else 'FAIL'} | {name} | {note}")
    print(res[-1], flush=True)


def save():
    open(f"{OUT}/results_w.txt", "w").write("\n".join(res) + "\n")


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


sh("shell", "settings", "put", "global", "hide_error_dialogs", "1")
sh("shell", "cmd", "uimode", "night", "yes")
sh("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
sh("shell", "pm", "grant", PKG, "android.permission.READ_MEDIA_VIDEO")
sh("shell", "pm", "grant", PKG, "android.permission.READ_MEDIA_IMAGES")
sh("monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(35)

try:
    for attempt in range(3):
        if not login_screen():
            break
        sh("shell", "input", "tap", str(int(W * 0.5)), str(int(H * 0.435)))
        sh("shell", "input", "text", EMAIL)
        sh("shell", "input", "keyevent", "61"); time.sleep(0.8)
        sh("shell", "input", "text", PW.replace("!", "\\!"))
        sh("shell", "input", "keyevent", "111"); time.sleep(1)
        if not tap("دخول"):
            sh("shell", "input", "tap", str(int(W * 0.5)), str(int(H * 0.587)))
        time.sleep(15)
        shot(f"w0-after-login-{attempt}")
    for _ in range(2):
        for _i in range(6):
            sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.8)), str(int(W * 0.5)), str(int(H * 0.2)), "250")
            time.sleep(0.4)
        sh("shell", "input", "tap", str(int(W * 0.5)), str(int(H * 0.852)))
        time.sleep(4)
    time.sleep(15)
    rec("login", not login_screen(), "logged in" if not login_screen() else "STILL ON LOGIN")
except Exception:
    rec("login", False, traceback.format_exc(limit=2).replace("\n", " ")[:150])
save()

# قياس الملف الأصلي قبل التنزيل
try:
    sh("root")
    time.sleep(2)
    cache_dir = f"/data/data/{PKG}/cache/wanas-downloads"
    before = sh("shell", "ls", "-t", cache_dir).stdout.decode().split()
    rec("cache-before", True, f"files={len(before)}")
except Exception:
    before = []
    rec("cache-before", False, "adb root failed")

try:
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"wanas:///post/{POST}", PKG)
    time.sleep(10)
    shot("w1-post")
    opened = tap("تنزيل ميديا المنشور")
    time.sleep(3)
    shot("w2-quality-dialog")
    picked = tap("HD — 720p") or tap("الأصلية (من غير ضغط)")
    rec("download-start", opened and picked, f"tapped download={opened} picked quality={picked}")
    time.sleep(8)
    shot("w3-downloading")
    time.sleep(70)
    shot("w4-after-download")
except Exception:
    rec("download-start", False, traceback.format_exc(limit=2).replace("\n", " ")[:150])
save()

# سحب الملف الناتج
try:
    after = sh("shell", "ls", "-t", cache_dir).stdout.decode().split()
    new = [f for f in after if f not in before and f.endswith(".mp4")]
    if new:
        name = new[0]
        sh("pull", f"{cache_dir}/{name}", f"{OUT}/downloaded.mp4")
        size = os.path.getsize(f"{OUT}/downloaded.mp4") if os.path.exists(f"{OUT}/downloaded.mp4") else 0
        rec("downloaded-file", size > 1000, f"{name} bytes={size}")
    else:
        rec("downloaded-file", False, "no new mp4 in cache; listing=" + ",".join(after[:6]))
except Exception:
    rec("downloaded-file", False, traceback.format_exc(limit=2).replace("\n", " ")[:150])

# صور من المعرض كمان (لو اتخزن)
try:
    gal = sh("shell", "ls", "-t", "/sdcard/DCIM/Camera").stdout.decode().split()[:5]
    rec("gallery", bool(gal), ",".join(gal))
except Exception:
    rec("gallery", False, "no gallery listing")

save()
print("\n".join(res))
