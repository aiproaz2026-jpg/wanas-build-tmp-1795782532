#!/usr/bin/env python3
import os, subprocess, time
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
def sh(*a, t=60):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t)
    except Exception as e: return subprocess.CompletedProcess(a, 1, b"", str(e).encode())
sh("shell", "pm", "clear", PKG); time.sleep(2); sh("logcat", "-c")
sh("shell", "am", "start", "-n", f"{PKG}/.MainActivity")
for i, w in enumerate((15, 30, 45)):
    time.sleep(w if i == 0 else 15)
    open(f"{OUT}/lc2-0{i+1}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
    top = sh("shell", "top", "-b", "-n", "1", "-m", "8").stdout.decode("utf8", "ignore")
    open(f"{OUT}/lc2-top{i+1}.txt", "w").write(top)
sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
open(f"{OUT}/lc2-ui.xml", "w").write(sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore"))
log = sh("logcat", "-d", "-v", "time").stdout.decode("utf8", "ignore")
keep = [l for l in log.splitlines() if any(k in l for k in ("ReactNativeJS", "AndroidRuntime", "FATAL", "wanas", "chromium", "WebView", "ExpoModules", "Skia", "OpenGL", "EGL", "Choreographer"))
        and "nativeloader" not in l and "ActivityTaskManager" not in l]
open(f"{OUT}/lc2-log.txt", "w").write("\n".join(keep[-400:]) + "\n")
open(f"{OUT}/results_lc2.txt", "w").write(f"lines={len(keep)}\n")
print("done")
