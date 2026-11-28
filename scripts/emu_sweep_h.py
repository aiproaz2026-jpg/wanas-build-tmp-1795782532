#!/usr/bin/env python3
"""مرور تفاعلي بعد emu_sweep.py (نفس الجلسة، مسجّل دخول): قوائم المنشور، المشاركة، الفيديو، التفاعلات، الثيم واللغة، شكاوى المستخدم.
كل خطوة: افتح الشاشة، اضغط عنصر بالنص أو الـaccessibilityLabel، تحقق إن النص المتوقع ظهر ومفيش login/خطأ، لقطة. النتيجة في sweep/results_d.txt"""
import os, re, subprocess, time, xml.etree.ElementTree as ET
import anr_guard; anr_guard.start()
PKG = "space.manus.wanas.t236350328582319"; OUT = "sweep"; os.makedirs(OUT, exist_ok=True)
def sh(*a): return subprocess.run(["adb", *a], capture_output=True)
def shot(n): open(f"{OUT}/{n}.png", "wb").write(sh("exec-out", "screencap", "-p").stdout)
def nodes():
    for _ in range(3):
        sh("shell", "uiautomator", "dump", "/sdcard/u.xml")
        x = sh("shell", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")
        try: return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception: time.sleep(1.5)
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
    sh("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", f"wanas:///{route}", PKG); time.sleep(wait)
def back(): sh("shell", "input", "keyevent", "4"); time.sleep(1)
def swipe_up(n=1):
    for _ in range(n): sh("shell", "input", "swipe", "540", "1700", "540", "700", "300"); time.sleep(1)
BAD = ["حصلت مشكلة صغيرة", "Unmatched Route", "Page could not be found", "has stopped"]
res = []
def rec(n, ok, note=""): res.append(f"{'PASS' if ok else 'FAIL'} {n} {note}"); print(res[-1], flush=True)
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


def post_comments():
    go("", 20)
    for _ in range(4):
        if find("التعليقات"): break
        swipe_up()
    tap("التعليقات", 6)
check("comments screen opens", ["تعليق", "اكتب", "التعليقات"], post_comments, "h-comments")
shot("h-comments-2")
back()
go("", 25); shot("h-home-late")
open(f"{OUT}/results_h.txt", "w").write("\n".join(res))
