import json, os, subprocess, urllib.request, time
SUPA = "https://jsahypfghttityckdkpu.supabase.co"
ANON = open(os.path.join(os.path.dirname(__file__), "peer", "anon.txt")).read().strip()
Q1 = "bc12ad0e-4681-4246-b9a5-187730357ac9"; Q2 = "816f4675-720c-493a-82ff-034dcc40f612"
def post(path, body, jwt=None):
    r = urllib.request.Request(SUPA + path, json.dumps(body).encode(), {"apikey": ANON, "Authorization": "Bearer " + (jwt or ANON), "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(r, timeout=30))
def start():
    """يرجّع Popen لعملية الطرف التاني (QA2) في غرفتي المكالمة الصوتية والفيديو، أو None لو فشل."""
    try:
        pw = os.environ.get("WANAS_QA2_PASSWORD", "")
        jwt = post("/auth/v1/token?grant_type=password", {"email": "wanas.qa2@mailinator.com", "password": pw})["access_token"]
        pair = "-".join(sorted([Q1, Q2])); pages = []
        here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "peer")
        for kind, name in (("vcall", "vcall"), ("call", "call")):
            t = post("/functions/v1/voice-token", {"kind": kind, "id": pair}, jwt)
            pages.append({"file": os.path.join(here, name + ".html"), "url": t["url"], "token": t["token"], "name": name})
        env = dict(os.environ, PT_DIR="/tmp/pt")
        os.makedirs("/tmp/pt", exist_ok=True)
        subprocess.run(["npm", "i", "--prefix", "/tmp/pt", "puppeteer-core"], capture_output=True, timeout=120)
        p = subprocess.Popen(["node", os.path.join(here, "peer.js"), json.dumps(pages)], env=env, stdout=open("/tmp/peer.log", "w"), stderr=subprocess.STDOUT)
        time.sleep(15); return p
    except Exception as e:
        print("peer start failed", e, flush=True); return None
