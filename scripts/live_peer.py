import json, os, urllib.request
SUPA = "https://jsahypfghttityckdkpu.supabase.co"
ANON = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "peer", "anon.txt")).read().strip()
QP = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "qa_posts.json")))
QA, QA2 = QP["qa"], QP["qa2"]
def req(method, path, body=None, jwt=None, extra=None):
    h = {"apikey": ANON, "Authorization": "Bearer " + (jwt or ANON), "Content-Type": "application/json"}; h.update(extra or {})
    r = urllib.request.Request(SUPA + path, json.dumps(body).encode() if body is not None else None, h, method=method)
    try:
        x = urllib.request.urlopen(r, timeout=30); t = x.read().decode(); return x.status, (json.loads(t) if t else {})
    except urllib.error.HTTPError as e: return e.code, e.read().decode()[:200]
def login(email, pw): return req("POST", "/auth/v1/token?grant_type=password", {"email": email, "password": pw})[1]["access_token"]
def j2(): return login("wanas.qa2@mailinator.com", os.environ.get("WANAS_QA2_PASSWORD", ""))
def j1(): return login("wanas.qa@mailinator.com", os.environ.get("WANAS_QA_PASSWORD", ""))
