"""Stream D test: translate cache + ai-chat answer + friendly errors. Creates and deletes one test user."""
import json, os, re, random, urllib.request
B = "https://jsahypfghttityckdkpu.supabase.co"
ANON = re.search(r'eyJhbGciOiJIU[A-Za-z0-9._-]*', open(os.path.join(os.path.dirname(__file__), '..', 'app.config.ts')).read()).group(0)
PAT = open('/home/sandbox/.vault/supabase-access-token-c30c6f/password').read().strip()
def req(method, url, body=None, headers=None):
    h = {"content-type": "application/json"}; h.update(headers or {})
    r = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, method=method, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as x:
            t = x.read().decode(); return x.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try: return e.code, json.loads(t)
        except Exception: return e.code, t
def sql(q): return req("POST", "https://api.supabase.com/v1/projects/jsahypfghttityckdkpu/database/query", {"query": q}, {"Authorization": "Bearer " + PAT})[1]
e = f"wqd{random.randint(1000,99999)}@mailinator.com"
s, r = req("POST", B + "/auth/v1/signup", {"email": e, "password": "Wanas!Qa2026", "data": {"username": f"d{random.randint(100,999)}"}}, {"apikey": ANON})
uid = r["id"] if "id" in r else r["user"]["id"]
sql(f"update auth.users set email_confirmed_at=now() where id='{uid}'")
s, r = req("POST", B + "/auth/v1/token?grant_type=password", {"email": e, "password": "Wanas!Qa2026"}, {"apikey": ANON})
H = {"apikey": ANON, "authorization": "Bearer " + r["access_token"]}
res = []
def chk(n, ok, info=""):
    res.append(bool(ok)); print(("PASS " if ok else "FAIL ") + n, "" if ok else info)
txt = f"صباح الخير يا صحبي {random.randint(1,10**6)}"
s1, b1 = req("POST", B + "/functions/v1/translate", {"text": txt, "target": "en"}, H)
chk("translate ok", s1 == 200 and b1.get("ok") and b1.get("text"), f"{s1} {b1}")
s2, b2 = req("POST", B + "/functions/v1/translate", {"text": txt, "target": "en"}, H)
chk("translate second call served from cache", s2 == 200 and b2.get("cached") is True and b2.get("text") == b1.get("text"), f"{s2} {b2}")
s3, b3 = req("POST", B + "/functions/v1/translate", {"text": "x", "target": "zz"}, H)
chk("translate bad target = 400", s3 == 400, f"{s3}")
s4, b4 = req("POST", B + "/functions/v1/ai-chat", {"messages": [{"role": "user", "content": "قولي جملة ترحيب قصيرة"}]}, H)
chk("ai-chat reply", s4 == 200 and b4.get("reply"), f"{s4} {b4}")
s5, b5 = req("POST", B + "/functions/v1/ai-chat", {"messages": []}, H)
chk("ai-chat empty = 400", s5 == 400, f"{s5}")
sql("delete from public.ai_cache where kind='translate' and value is not null and created_at > now() - interval '5 minutes'")
sql(f"delete from auth.users where id='{uid}'")
print(f"{sum(1 for x in res if x)}/{len(res)} passed")
