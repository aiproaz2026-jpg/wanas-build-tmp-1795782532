#!/usr/bin/env python3
"""فحص تشغيل التطبيق بس: هل بيفتح ولا بيقع؟ بيسجّل pid، الشاشة اللي في المقدمة، وآخر أخطاء التطبيق."""
import os, re, subprocess, time
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
res = []
def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/lc-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def rec(n, note=""): res.append(f"{n} | {note}"); print(res[-1], flush=True)

sh("shell", "pm", "clear", PKG); time.sleep(2)
sh("shell", "logcat", "-c")
r = sh("shell", "am", "start", "-n", f"{PKG}/.MainActivity")
rec("am-start", r.stdout.decode("utf8", "ignore").strip()[:200] + " ERR:" + r.stderr.decode("utf8", "ignore").strip()[:200])
time.sleep(25)
pid = sh("shell", "pidof", PKG).stdout.decode().strip()
rec("pid", pid or "none")
out = sh("shell", "dumpsys", "window", "windows").stdout.decode("utf8", "ignore")
m = re.findall(r"mCurrentFocus=.*?([A-Za-z0-9_\.]+)/", out)
rec("focus", m[-1] if m else "unknown")
shot("01-after-start")
time.sleep(15)
pid2 = sh("shell", "pidof", PKG).stdout.decode().strip()
rec("pid-40s", pid2 or "none")
shot("02-after-40s")
log = sh("logcat", "-d", "-t", "400").stdout.decode("utf8", "ignore")
errs = [l for l in log.splitlines() if re.search(r"FATAL|AndroidRuntime|ReactNativeJS.*(Error|error)|Unable to start activity", l)]
open(f"{OUT}/lc-logcat.txt", "w").write("\n".join(errs[-60:]) + "\n")
rec("errors", str(len(errs)))
open(f"{OUT}/results_lc.txt", "w").write("\n".join(res) + "\n")
