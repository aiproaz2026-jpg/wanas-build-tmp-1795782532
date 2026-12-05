#!/usr/bin/env python3
"""فحص تشغيل التطبيق: هل بيفتح ولا بيقع؟

بيرمي: ١) monkey على اللانشر (أدق طريقة، بتقرا الـlauncher activity من المانيفست)،
٢) لو مافتحش، deep link، ٣) وبيسجّل pid والشاشة اللي في المقدمة وكل الـlogcat بدون فلترة.
الصور: sweep/lc-*.png — النتيجة: sweep/results_lc.txt + sweep/lc-logcat.txt
"""
import os, re, subprocess, time
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
res = []


class _R:
    def __init__(self, out=b""): self.stdout = out; self.stderr = b""; self.returncode = 1


def sh(*a, t=40):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t)
    except Exception: return _R()


def shot(n): open(f"{OUT}/lc-{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def rec(n, note=""): res.append(f"{n} | {note}"); print(res[-1], flush=True)
def save(): open(f"{OUT}/results_lc.txt", "w").write("\n".join(res) + "\n")


def pid(): return sh("shell", "pidof", PKG).stdout.decode().strip()
def focus():
    out = sh("shell", "dumpsys", "activity", "activities").stdout.decode("utf8", "ignore")
    m = re.findall(r"mResumedActivity.*?([A-Za-z0-9_\.]+)/([A-Za-z0-9_\.\$]+)", out)
    return (m[-1][0] + "/" + m[-1][1]) if m else "unknown"


sh("shell", "pm", "clear", PKG); time.sleep(2)
sh("shell", "logcat", "-c"); time.sleep(1)

# ١) monkey — بيستخدم intent اللانشر الرسمي
r = sh("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
rec("monkey", r.stdout.decode("utf8", "ignore").strip()[-160:])
time.sleep(20)
rec("pid-after-monkey", pid() or "none")
rec("focus-after-monkey", focus())
shot("01-after-monkey")
save()

# ٢) لو لسه مافتحش، جرّب الـdeep link
if not pid():
    r2 = sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-c", "android.intent.category.BROWSABLE", "-d", "wanas:///", PKG)
    rec("deeplink", r2.stdout.decode("utf8", "ignore").strip()[:200] + " ERR:" + r2.stderr.decode("utf8", "ignore").strip()[:200])
    time.sleep(15)
    rec("pid-after-deeplink", pid() or "none")
    rec("focus-after-deeplink", focus())
    shot("02-after-deeplink")
    save()

# ٣) logcat كامل (آخر ٦٠٠ سطر) — عشان أي كراش native مابيسيبش FATAL
log = sh("shell", "logcat -d | grep -iE 'wanas|FATAL|AndroidRuntime|StackOverflow|signal 11|Exception|keeps stopping' | tail -250").stdout.decode("utf8", "ignore")
open(f"{OUT}/lc-logcat.txt", "w").write(log)
errs = [l for l in log.splitlines() if re.search(r"FATAL|AndroidRuntime|StackOverflow|SIGSEGV|signal 11|Unable to start|Exception|ReactNativeJS", l)]
rec("error-lines", str(len(errs)))
for l in errs[-12:]: rec("  err", l[:200])
save()
print("\n".join(res))
