#!/usr/bin/env python3
import os, subprocess, time, re
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
def sh(*a, t=40):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t)
    except Exception as e: return subprocess.CompletedProcess(a, 1, b"", str(e).encode())
def txt(*a, t=40): return sh(*a, t=t).stdout.decode("utf8", "ignore")
res = open(f"{OUT}/results_lc2.txt", "w")
def note(s):
    res.write(s + "\n"); res.flush(); print(s, flush=True)
sh("shell", "pm", "clear", PKG); time.sleep(2); sh("logcat", "-c")
sh("shell", "am", "start", "-n", f"{PKG}/.MainActivity")
def snap(tag):
    open(f"{OUT}/lc2-{tag}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
    sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
    x = txt("shell", "cat", "/sdcard/u.xml")
    texts = re.findall(r'text="([^"]+)"', x)
    note(f"{tag}: nodes={x.count('<node')} texts={texts[:12]}")
    note(f"{tag}: focus={txt('shell','dumpsys','window','|','grep','mCurrentFocus')[:200].strip()}")
time.sleep(20); snap("a20")
time.sleep(40); snap("b60")
note("airplane on"); sh("shell", "cmd", "connectivity", "airplane-mode", "enable"); time.sleep(25); snap("c_air")
sh("shell", "cmd", "connectivity", "airplane-mode", "disable")
sh("shell", "am", "force-stop", PKG); time.sleep(2)
sh("shell", "am", "start", "-n", f"{PKG}/.MainActivity"); time.sleep(40); snap("d_warm")
log = txt("logcat", "-d", "-v", "time", t=60)
keep = [l for l in log.splitlines() if any(k in l for k in ("ReactNativeJS", "AndroidRuntime", "FATAL", "ANR"))]
open(f"{OUT}/lc2-log.txt", "w").write("\n".join(keep[-300:]) + "\n")
note("done")
