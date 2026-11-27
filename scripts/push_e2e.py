"""Stream D test: notification insert -> push_dispatch row (trigger) -> cron push-drain claims it. Cleans up."""
import json, os, random, re, time, urllib.request
PAT = open('/home/sandbox/.vault/supabase-access-token-c30c6f/password').read().strip()
P = "jsahypfghttityckdkpu"
def sql(q):
    r = urllib.request.Request(f"https://api.supabase.com/v1/projects/{P}/database/query", json.dumps({"query": q}).encode(), {"Authorization": "Bearer " + PAT, "content-type": "application/json"})
    with urllib.request.urlopen(r, timeout=60) as x: return json.loads(x.read())
def req(m, u, b=None, h=None):
    r = urllib.request.Request(u, json.dumps(b).encode() if b is not None else None, method=m, headers={"content-type": "application/json", **(h or {})})
    with urllib.request.urlopen(r, timeout=60) as x: return json.loads(x.read())
keys = req("GET", f"https://api.supabase.com/v1/projects/{P}/api-keys", None, {"Authorization": "Bearer " + PAT})
SV = next(k["api_key"] for k in keys if k.get("name") == "service_role")
mk = lambda t: req("POST", f"https://{P}.supabase.co/auth/v1/admin/users", {"email": f"wq{t}{random.randint(1000,99999)}@mailinator.com", "password": "Wq1!"+os.urandom(8).hex(), "email_confirm": True, "user_metadata": {"username": f"{t}{random.randint(100,999)}"}}, {"apikey": SV, "authorization": "Bearer " + SV})["id"]
a, b = mk("pa"), mk("pb")
res = []
def chk(n, ok): res.append(bool(ok)); print(("PASS " if ok else "FAIL ") + n)
try:
    tok = f"ExponentPushToken[wqtest{random.randint(10**5,10**6)}]"
    sql(f"insert into public.push_tokens (user_id, recipient_id, token, platform) values ('{b}','{b}','{tok}','android')")
    sql(f"insert into public.notifications (recipient_id, actor_id, kind, title, payload) values ('{b}','{a}','friend_request','طلب صداقة','{{\"text\":\"اختبار\"}}')")
    sql(f"insert into public.notifications (recipient_id, actor_id, kind, title, payload) values ('{b}','{b}','friend_request','self','{{}}')")
    rows = sql(f"select id, status, attempts from public.push_dispatch where user_id='{b}'")
    chk("trigger enqueued exactly one push (none for self-notification)", len(rows) == 1)
    for _ in range(14):
        time.sleep(10)
        rows = sql(f"select status, attempts, last_error from public.push_dispatch where user_id='{b}'")
        if rows and rows[0]["status"] != "pending": break
    chk(f"cron push-drain claimed the row ({rows[0] if rows else None})", rows and rows[0]["status"] in ("processing", "sent", "failed") and rows[0]["attempts"] >= 1)
finally:
    sql(f"delete from public.push_dispatch where user_id in ('{a}','{b}'); delete from public.notifications where recipient_id in ('{a}','{b}'); delete from public.push_tokens where user_id in ('{a}','{b}')")
    for u in (a, b): req("DELETE", f"https://{P}.supabase.co/auth/v1/admin/users/{u}", None, {"apikey": SV, "authorization": "Bearer " + SV})
print(f"{sum(res)}/{len(res)} passed")
