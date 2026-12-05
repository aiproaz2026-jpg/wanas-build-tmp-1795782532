import json, os, subprocess, urllib.request, time
SUPA = "https://jsahypfghttityckdkpu.supabase.co"
ANON = open(os.path.join(os.path.dirname(__file__), "peer", "anon.txt")).read().strip()
Q1 = "ebac6aab-6fed-4694-a5b7-cd275b64ddcc"; Q2 = "662040e7-15c1-4dc6-92e9-5361dd6e0d7d"
MAJLIS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "qa_posts.json")))["majlis"]
def post(path, body, jwt=None):
    r = urllib.request.Request(SUPA + path, json.dumps(body).encode(), {"apikey": ANON, "Authorization": "Bearer " + (jwt or ANON), "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(r, timeout=30))
def start(q1=None, q2=None, jwt=None):
    """يرجّع Popen لعملية الطرف التاني (QA2) في غرفتي المكالمة الصوتية والفيديو، أو None لو فشل."""
    try:
        pw = os.environ.get("WANAS_QA2_PASSWORD", "")
        jwt = jwt or post("/auth/v1/token?grant_type=password", {"email": "wanas.qa2@mailinator.com", "password": pw})["access_token"]
        pair = "-".join(sorted([q1 or Q1, q2 or Q2])); pages = []
        here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "peer")
        for kind, name in (("call", "call"),):
            t = post("/functions/v1/voice-token", {"kind": kind, "id": (MAJLIS if kind == "council" else pair)}, jwt)
            pages.append({"file": os.path.join(here, ("call" if name == "council" else name) + ".html"), "url": t["url"], "token": t["token"], "name": name})
        env = dict(os.environ, PT_DIR="/tmp/pt")
        os.makedirs("/tmp/pt", exist_ok=True)
        pkg = "puppeteer"
        if os.path.exists("/usr/bin/google-chrome"):
            pkg = "puppeteer-core"; env["CHROME"] = "/usr/bin/google-chrome"
        else:
            env["PT_PKG"] = "puppeteer"
        subprocess.run(["npm", "i", "--prefix", "/tmp/pt", pkg], capture_output=True, timeout=300)
        p = subprocess.Popen(["node", os.path.join(here, "peer.js"), json.dumps(pages)], env=env, stdout=open("/tmp/peer.log", "w"), stderr=subprocess.STDOUT)
        time.sleep(15); return p
    except Exception as e:
        print("peer start failed", e, flush=True); return None
