#!/usr/bin/env python3
"""يرفع لقطات sweep/*.png الجديدة لفرع shots في نفس الريبو أثناء التشغيل (GITHUB_TOKEN) عشان تتشاف لحظة ما تتصوّر."""
import base64, glob, json, os, time, urllib.request, urllib.error
repo = os.environ.get("GITHUB_REPOSITORY"); tok = os.environ.get("GITHUB_TOKEN"); run = os.environ.get("GITHUB_RUN_ID", "x")
if not (repo and tok): raise SystemExit(0)
H = {"Authorization": f"Bearer {tok}", "Accept": "application/vnd.github+json"}
def api(method, path, body=None):
    r = urllib.request.Request(f"https://api.github.com/repos/{repo}{path}", method=method, headers=H, data=json.dumps(body).encode() if body else None)
    try:
        with urllib.request.urlopen(r, timeout=60) as x: return json.loads(x.read() or b"{}")
    except urllib.error.HTTPError as e: return {"_err": e.code}
mark = "/tmp/pushed_shots.txt"; done = set(open(mark).read().split("\n")) if os.path.exists(mark) else set()
if api("GET", "/git/ref/heads/shots").get("_err"):
    sha = api("GET", "/git/ref/heads/main").get("object", {}).get("sha")
    if sha: api("POST", "/git/refs", {"ref": "refs/heads/shots", "sha": sha})
for f in sorted(glob.glob("sweep/*.png") + glob.glob("sweep/*.txt") + ["screen.png"]):
    if not os.path.exists(f): continue
    sig = f"{f}:{os.path.getsize(f)}"
    if sig in done: continue
    b = base64.b64encode(open(f, "rb").read()).decode()
    path = f"/contents/shots/{run}/{os.path.basename(f)}"
    res = {}
    for attempt in range(5):
        cur = api("GET", path + "?ref=shots"); body = {"message": f"shot {os.path.basename(f)}", "content": b, "branch": "shots"}
        if cur.get("sha"): body["sha"] = cur["sha"]
        res = api("PUT", path, body)
        if not res.get("_err"): break
        time.sleep(1.5 + attempt)
    if not res.get("_err"):
        done.add(sig); open(mark, "a").write(sig + "\n")
