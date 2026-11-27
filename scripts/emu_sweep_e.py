#!/usr/bin/env python3
"""رفع ملفات كبيرة من التطبيق نفسه (بعد emu_sweep_d.py): صوت أكبر من 48 ميجا وفيديو أكبر من 50 ميجا.
أفضل جهد عبر منتقي الملفات بتاع الأندرويد؛ لو المنتقي مختلف بيسجّل FAIL مع لقطة بدل ما يخبّي. النتيجة: sweep/results_e.txt"""
import os, re, subprocess, time, wave, struct, math, shutil, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/{re.sub(r'[^A-Za-z0-9_.-]+', '_', n)}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def nodes():
    for _ in range(3):
        sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
        x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
        try: return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception: time.sleep(1.5)
    return []
def label(n): return (n.get("text") or "") + " " + (n.get("content-desc") or "")
def text(): return " ".join(label(n) for n in nodes())
def find(t):
    for n in nodes():
        if t in label(n): return n
def tap(t, wait=2):
    n = find(t)
    if not n: return False
    l, tt, r, b = map(int, re.findall(r"\d+", n.get("bounds"))); sh("shell", "input", "tap", str((l + r) // 2), str((tt + b) // 2)); time.sleep(wait); return True
def go(route, wait=8):
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"wanas:///{route}", PKG); time.sleep(wait)
def alive(): return bool(sh("shell", "pidof", PKG).stdout.strip())
res = []
def rec(n, ok, note=""): res.append(f"{'PASS' if ok else 'FAIL'} {n} {note}"); print(res[-1], flush=True)

# --- ملفات الاختبار ---
os.makedirs("/tmp/big", exist_ok=True)
wavp = "/tmp/big/wanas_big_audio.wav"
with wave.open(wavp, "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(44100)
    chunk = b"".join(struct.pack("<h", int(8000 * math.sin(2 * math.pi * 440 * i / 44100))) for i in range(44100))
    for _ in range(360): w.writeframes(chunk)  # ~6 دقايق ~ 31MB؟ نكرر لحد >48MB
    for _ in range(330): w.writeframes(chunk)
vidp = "/tmp/big/wanas_big_video.mp4"
have_ff = bool(shutil.which("ffmpeg"))
if have_ff:
    subprocess.run(["ffmpeg", "-y", "-f", "lavfi", "-i", "testsrc=size=1280x720:rate=30", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "75",
                    "-c:v", "libx264", "-b:v", "6M", "-pix_fmt", "yuv420p", "-c:a", "aac", vidp], capture_output=True)
sizes = {p: os.path.getsize(p) // 1048576 for p in (wavp, vidp) if os.path.exists(p)}
print("test files MB:", sizes, flush=True)
for p in sizes: sh("push", p, "/sdcard/Download/" + os.path.basename(p)); sh("shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file:///sdcard/Download/" + os.path.basename(p))

def upload(name, tool_label, fname, expect_ok):
    if fname not in [os.path.basename(p) for p in sizes]:
        rec(name, False, "test file not generated (no ffmpeg?)"); return
    go("post/new")
    ok_tap = tap(tool_label)
    time.sleep(4); shot(f"e-{name}-picker")
    # منتقي الملفات: افتح التنزيلات لو لازم، واضغط على الملف
    for _ in range(3):
        if find(fname): break
        tap("Downloads") or tap("التنزيلات") or tap("Show roots") or tap("Open from")
        time.sleep(2)
    picked = tap(fname, 6)
    shot(f"e-{name}-after-pick")
    t = text()
    if find("انشر") or find("نشر"):
        tap("انشر") or tap("نشر")
    deadline = time.time() + 240
    while time.time() < deadline:
        t = text()
        if any(k in t for k in ("اترفع", "ظهر أول", "نجح")) or not alive(): break
        time.sleep(10)
    shot(f"e-{name}-result")
    done = alive() and any(k in t for k in ("اترفع", "ظهر أول", "نجح"))
    rec(name, done, f"tap_tool={ok_tap} picked={picked}" + ("" if done else " (no success text; see screenshots)"))
upload("upload audio >48MB (wav)", "صوت من الجهاز", "wanas_big_audio.wav", True)
upload("upload video >50MB", "فيديو", "wanas_big_video.mp4", True)
log = sh("logcat", "-d").stdout.decode("utf8", "ignore")
fatal = [l for l in log.splitlines() if "FATAL EXCEPTION" in l or "OutOfMemory" in l][:5]
rec("no-fatal/OOM during big uploads", not fatal, "; ".join(fatal[:2]))
open(f"{OUT}/results_e.txt", "w").write("\n".join(res) + "\n")
