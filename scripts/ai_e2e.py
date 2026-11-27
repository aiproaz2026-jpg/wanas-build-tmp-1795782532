"""Stream D test: translate cache + ai-chat answer + friendly errors. Creates and deletes one test user."""
import secrets
QA_PW = "Wq1!" + secrets.token_urlsafe(12)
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
_keys = req("GET", "https://api.supabase.com/v1/projects/jsahypfghttityckdkpu/api-keys", None, {"Authorization": "Bearer " + PAT})[1]
SERVICE = next(k["api_key"] for k in _keys if k.get("name") == "service_role")
def newuser(tag):
    # admin API: creates a confirmed user without sending any email (signup email rate limit is shared)
    e = f"wq{tag}{random.randint(1000,99999)}@mailinator.com"
    s, r = req("POST", B + "/auth/v1/admin/users", {"email": e, "password": QA_PW, "email_confirm": True, "user_metadata": {"username": f"{tag}{random.randint(100,999)}"}}, {"apikey": SERVICE, "authorization": "Bearer " + SERVICE})
    uid = r["id"]
    s, r = req("POST", B + "/auth/v1/token?grant_type=password", {"email": e, "password": QA_PW}, {"apikey": ANON})
    return uid, {"apikey": ANON, "authorization": "Bearer " + r["access_token"]}
uid, H = newuser("d")
uid2, H2 = newuser("e")
res = []
def chk(n, ok, info=""):
    res.append(bool(ok)); print(("PASS " if ok else "FAIL ") + n, "" if ok else info)
txt = f"صباح الخير يا صحبي {random.randint(1,10**6)}"
s1, b1 = req("POST", B + "/functions/v1/translate", {"text": txt, "target": "en"}, H)
chk("translate ok", s1 == 200 and b1.get("ok") and b1.get("text"), f"{s1} {b1}")
s2, b2 = req("POST", B + "/functions/v1/translate", {"text": txt, "target": "en"}, H)
chk("translate stores nothing server-side (no cached flag)", b2.get("cached") is None and not sql("select 1 from public.ai_cache where kind='translate' and created_at > now() - interval '5 minutes'"), f"{s2} {b2}")
for tg in ("masri", "ckb", "am", "fil"):
    sx, bx = req("POST", B + "/functions/v1/translate", {"text": "hello friend", "target": tg, "source": "en"}, H)
    chk(f"translate target {tg} accepted (200 or friendly busy)", sx in (200, 503) and (bx.get("ok") or bx.get("busy")), f"{sx} {bx}")
s3, b3 = req("POST", B + "/functions/v1/translate", {"text": "x", "target": "zz"}, H)
chk("translate bad target = 400", s3 == 400, f"{s3}")
s4, b4 = req("POST", B + "/functions/v1/ai-chat", {"messages": [{"role": "user", "content": "قولي جملة ترحيب قصيرة"}]}, H)
chk("ai-chat reply", s4 == 200 and b4.get("reply"), f"{s4} {b4}")
s5, b5 = req("POST", B + "/functions/v1/ai-chat", {"messages": []}, H)
chk("ai-chat empty = 400", s5 == 400, f"{s5}")
# privacy: neither user can read, write or delete the cache directly (owner-only: only the server can)
for who, hh in (("user A", H), ("user B", H2)):
    sr, br = req("GET", B + "/rest/v1/ai_cache?select=*", None, hh)
    chk(f"{who} cannot read ai_cache", sr in (401, 403) or br == [], f"{sr} {br}")
    sw, bw = req("POST", B + "/rest/v1/ai_cache", {"key": "x", "value": "y"}, hh)
    chk(f"{who} cannot write ai_cache", sw in (401, 403), f"{sw} {bw}")
    sd, bd = req("DELETE", B + "/rest/v1/ai_cache?key=neq.zz", None, hh)
    chk(f"{who} cannot delete ai_cache", sd in (401, 403) or bd in ([], None), f"{sd} {bd}")
c = sql("select count(*) as n from information_schema.columns where table_name='ai_cache' and column_name in ('user_id','uid','owner')")
chk("ai_cache has no user column (cannot expose who asked)", c[0]["n"] == 0, str(c))
sql("delete from public.ai_cache where kind='translate' and value is not null and created_at > now() - interval '5 minutes'")
sql(f"delete from auth.users where id in ('{uid}','{uid2}')")
print(f"{sum(1 for x in res if x)}/{len(res)} passed")
