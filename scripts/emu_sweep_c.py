#!/usr/bin/env python3
"""Stream C: اختبار OOM على الإيميوليتر بعد emu_sweep.py (نفس الجلسة، مسجّل دخول): ٦٠ منشور في الملف الشخصي وتبويب الفيديو.
بيشترط: python3 scripts/seed_posts_c.py الأول. النتيجة في sweep/results_c.txt"""
import os, re, subprocess, time
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def alive(): return bool(sh("shell", "pidof", PKG).stdout.strip())
m = re.search(r"(\d+)x(\d+)", sh("shell", "wm", "size").stdout.decode()); W, H = int(m.group(1)), int(m.group(2))
res = []
def rec(n, ok, note=""): res.append(f"{'PASS' if ok else 'FAIL'} {n} {note}"); print(res[-1], flush=True)
def shot(n): open(f"{OUT}/{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
sh("logcat", "-c")
for route in ["profile", "video"]:
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"wanas:///{route}", PKG); time.sleep(8)
    for i in range(45):  # ~٦٠+ منشور
        sh("shell", "input", "swipe", str(W // 2), str(int(H * 0.8)), str(W // 2), str(int(H * 0.25)), "250"); time.sleep(0.6)
        if i % 15 == 0: shot(f"c-{route}-{i}")
        if not alive(): break
    rec(f"scroll-60-posts /{route} alive", alive())
    # ارجع لأعلى ونزل تاني
    for i in range(20): sh("shell", "input", "swipe", str(W // 2), str(int(H * 0.25)), str(W // 2), str(int(H * 0.8)), "200")
    rec(f"scroll-back /{route} alive", alive())
log = sh("logcat", "-d").stdout.decode("utf8", "ignore")
oom = [l for l in log.splitlines() if "OutOfMemory" in l or "FATAL EXCEPTION" in l or "Low on memory" in l][:20]
open(f"{OUT}/logcat_c.txt", "w").write(log)
rec("no-OOM-in-log", not oom, "; ".join(oom[:3]))
open(f"{OUT}/results_c.txt", "w").write("\n".join(res) + "\n")
