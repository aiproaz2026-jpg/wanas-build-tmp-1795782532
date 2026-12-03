#!/usr/bin/env python3
"""دخول حساب الفحص بحساب حقيقي: بيكتب الإيميل والباسورد في الخانتين، ويتأكد إن النص اتكتب فعلًا
قبل ما يدوس «دخول»، ويعيد المحاولة لو الشاشة لسه شاشة دخول."""
import re, time, subprocess, xml.etree.ElementTree as ET
import anr_guard

def _sh(*a):
    return subprocess.run(["adb", *a], capture_output=True)

def nodes():
    for _ in range(6):
        try:
            with anr_guard.LOCK:
                _sh("shell", "uiautomator", "dump", "/sdcard/q.xml")
                x = _sh("shell", "cat", "/sdcard/q.xml").stdout.decode("utf8", "ignore")
            return list(ET.fromstring(x[x.index("<?xml"):]).iter("node"))
        except Exception:
            with anr_guard.LOCK:
                _sh("shell", "pkill", "-f", "uiautomator")
            time.sleep(2)
    return []

def label(n):
    return (n.get("text") or "") + " " + (n.get("content-desc") or "")

def bounds(n):
    m = re.findall(r"\d+", n.get("bounds") or "[0,0][0,0]")
    l, t, r, b = map(int, m[:4])
    return l, t, r, b

def tap_node(n):
    l, t, r, b = bounds(n)
    _sh("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
    time.sleep(1)

def screen():
    m = re.findall(r"(\d+)x(\d+)", _sh("shell", "wm", "size").stdout.decode("utf8", "ignore"))
    return int(m[-1][0]), int(m[-1][1])

def edits(ns):
    return [n for n in ns if "EditText" in (n.get("class") or "")]

def on_login(ns=None):
    ns = ns if ns is not None else nodes()
    return any("دخول" in label(n) for n in ns)

def login(email, pw, tries=4, log=print):
    W, H = screen()
    for attempt in range(tries):
        ns = nodes()
        if not on_login(ns):
            log(f"login: already in (attempt {attempt})")
            return True
        es = edits(ns)
        if len(es) < 2:
            _sh("shell", "input", "tap", str(int(W * 0.5)), str(int(H * 0.435)))
            time.sleep(2)
            ns = nodes(); es = edits(ns)
        if len(es) < 2:
            log(f"login: only {len(es)} fields (attempt {attempt})")
            time.sleep(3)
            continue
        for node, val in ((es[0], email), (es[1], pw)):
            tap_node(node)
            for _ in range(45):
                _sh("shell", "input", "keyevent", "67")
            _sh("shell", "input", "text", val)
            time.sleep(1.5)
        filled = " ".join((n.get("text") or "") for n in edits(nodes()))
        if "@" not in filled:
            log(f"login: text did not land (attempt {attempt})")
            time.sleep(3)
            continue
        _sh("shell", "input", "keyevent", "111")
        time.sleep(1.2)
        btn = next((n for n in nodes() if (n.get("text") or "").strip() == "دخول"), None)
        if btn:
            tap_node(btn)
        else:
            _sh("shell", "input", "keyevent", "66")
        time.sleep(16)
        if not on_login():
            log("login: ok")
            return True
        log(f"login: still on login screen (attempt {attempt})")
    return False

def dismiss_onboarding(log=print):
    W, H = screen()
    for _ in range(3):
        ns = nodes()
        if any("قرأت وموافق" in label(n) for n in ns):
            n = next(n for n in ns if "قرأت وموافق" in label(n))
            tap_node(n); time.sleep(4); continue
        for _i in range(5):
            _sh("shell", "input", "swipe", str(int(W * 0.5)), str(int(H * 0.75)), str(int(W * 0.5)), str(int(H * 0.25)), "300")
            time.sleep(0.5)
        ns = nodes()
        if any("قرأت وموافق" in label(n) for n in ns):
            n = next(n for n in ns if "قرأت وموافق" in label(n))
            tap_node(n); time.sleep(4)
        else:
            break
