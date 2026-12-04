#!/usr/bin/env python3
import os, subprocess, time
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
def sh(*a, t=60):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t)
    except Exception as e: return subprocess.CompletedProcess(a, 1, b"", str(e).encode())
sh("shell", "pm", "clear", PKG); time.sleep(2); sh("logcat", "-c")
sh("shell", "am", "start", "-n", f"{PKG}/.MainActivity"); time.sleep(40)
open(f"{OUT}/lc2-01.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
log = sh("logcat", "-d", "-v", "time").stdout.decode("utf8", "ignore")
keep = [l for l in log.splitlines() if any(k in l for k in ("ReactNativeJS", "AndroidRuntime", "FATAL", "hermes", "Hermes", "wanas"))]
open(f"{OUT}/lc2-log.txt", "w").write("\n".join(keep[-300:]) + "\n")
open(f"{OUT}/results_lc2.txt", "w").write(f"lines={len(keep)}\n")
print("done")
