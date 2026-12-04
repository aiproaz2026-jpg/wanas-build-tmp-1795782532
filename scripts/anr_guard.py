"""CI emulator: نوافذ "System UI isn't responding" / "App isn't responding" بتغطي الشاشة وتمنع اللمس.
بيكشفها بالبكسل (كارت أبيض في نص الشاشة) وبيدوس "Wait" — من غير uiautomator عشان ميعملش تعارض مع السكربت."""
import threading, subprocess, time

LOCK = threading.RLock()  # قفل مشترك لو أي سكربت لسه بيستخدم uiautomator

def _adb(*a):
    return subprocess.run(["adb", *a], capture_output=True)

def _px(d, w, h, fx, fy):
    o = (int(fy * h) * w + int(fx * w)) * 4
    return d[o], d[o + 1], d[o + 2]

def dialog_up():
    raw = _adb("exec-out", "screencap").stdout
    if len(raw) < 64:
        return False
    w = int.from_bytes(raw[0:4], "little"); h = int.from_bytes(raw[4:8], "little")
    hdr = len(raw) - w * h * 4
    d = raw[hdr if 8 <= hdr <= 64 else 12:]
    r, g, b = _px(d, w, h, 0.5, 0.46)
    if not (r > 235 and g > 235 and b > 235):
        return False
    r2, g2, b2 = _px(d, w, h, 0.03, 0.46)
    return not (r2 > 235 and g2 > 235 and b2 > 235)

def _dims():
    raw = _adb("exec-out", "screencap").stdout
    if len(raw) < 64:
        return None
    return int.from_bytes(raw[0:4], "little"), int.from_bytes(raw[4:8], "little")

def dismiss():
    d = _dims()
    if not d:
        return False
    w, h = d
    # "Close app" الأول: النافذة دي بتبقى System UI نفسه، وقفله بيرجّعه يشتغل من غير النافذة
    _adb("shell", "input", "tap", str(int(w * 0.40)), str(int(h * 0.516)))
    time.sleep(1.2)
    if dialog_up():
        _adb("shell", "input", "keyevent", "4")
        time.sleep(1.0)
    if dialog_up():
        _adb("shell", "input", "tap", str(int(w * 0.40)), str(int(h * 0.566)))
    return True

_stuck = {"n": 0}

def _loop():
    while True:
        try:
            if dialog_up():
                _stuck["n"] += 1
                dismiss()
                if _stuck["n"] >= 4:
                    _adb("shell", "am", "force-stop", "com.android.systemui")
                    _stuck["n"] = 0
                time.sleep(2)
            else:
                _stuck["n"] = 0
        except Exception:
            pass
        time.sleep(3)

def start():
    threading.Thread(target=_loop, daemon=True).start()
