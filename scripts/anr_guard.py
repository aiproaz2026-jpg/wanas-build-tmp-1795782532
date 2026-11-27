"""CI emulator: system ANR dialogs ("Pixel Launcher isn't responding") cover the app. A daemon thread taps "Wait" on them."""
import re, subprocess, threading, time

def _adb(*a):
    return subprocess.run(["adb", *a], capture_output=True)

def _loop():
    while True:
        try:
            _adb("shell", "uiautomator", "dump", "/sdcard/anr_guard.xml")
            x = _adb("shell", "cat", "/sdcard/anr_guard.xml").stdout.decode("utf8", "ignore")
            if "isn't responding" in x or "keeps stopping" in x:
                m = re.search(r'text="Wait"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x)
                if m:
                    l, t, r, b = map(int, m.groups())
                    _adb("shell", "input", "tap", str((l + r) // 2), str((t + b) // 2))
        except Exception:
            pass
        time.sleep(4)

def start():
    threading.Thread(target=_loop, daemon=True).start()
