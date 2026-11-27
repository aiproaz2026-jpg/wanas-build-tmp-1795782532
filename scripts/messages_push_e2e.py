"""Stream D test: DM/group message -> push_dispatch rules (mute, block, held request). Cleans up."""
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
a, b = mk("ma"), mk("mb")
res = []
def chk(n, ok): res.append(bool(ok)); print(("PASS " if ok else "FAIL ") + n)
def cnt(u, kind=None):
    k = f" and data->>'kind'='{kind}'" if kind else ""
    return sql(f"select count(*) c from public.push_dispatch where user_id='{u}'{k}")[0]["c"]
def dm(s_, r_, body="مرحبا"): sql(f"insert into public.direct_messages (sender_id, recipient_id, body) values ('{s_}','{r_}','{body}')")
sq = None
try:
    tok = f"ExponentPushToken[wqm{random.randint(10**5,10**6)}]"
    sql(f"insert into public.push_tokens (user_id, recipient_id, token, platform) values ('{b}','{b}','{tok}','android')")
    dm(a, b); chk("DM creates a push for the recipient", cnt(b, "dm") == 1)
    r = sql(f"select title, body from public.push_dispatch where user_id='{b}' limit 1")[0]; chk("push has sender name + preview", r["body"] == "مرحبا" and r["title"])
    dm(b, a); chk("no push for the sender", cnt(a) == 0)
    sql(f"insert into public.muted_users (muter_id, muted_user_id) values ('{b}','{a}')"); dm(a, b)
    chk("muted sender creates no push", cnt(b, "dm") == 1)
    sql(f"delete from public.muted_users where muter_id='{b}'")
    sql(f"insert into public.message_requests (sender_id, recipient_id, status) values ('{a}','{b}','pending')")
    sql(f"delete from public.direct_messages where sender_id='{a}'"); sql(f"delete from public.push_dispatch where user_id='{b}'")
    dm(a, b, "سر"); dm(a, b, "سر2")
    chk("held request: one generic push only", cnt(b, "message_request") == 1 and cnt(b, "dm") == 0)
    r = sql(f"select body from public.push_dispatch where user_id='{b}' limit 1")[0]; chk("held push hides the text", "سر" not in r["body"])
    sql(f"insert into public.blocks (blocker_id, blocked_id) values ('{b}','{a}')"); sql(f"delete from public.push_dispatch where user_id='{b}'")
    dm(a, b); chk("blocked sender creates no push", cnt(b) == 0)
    sql(f"delete from public.blocks where blocker_id='{b}'")
    conv = sql("select gen_random_uuid() u")[0]["u"]
    sq = sql(f"insert into public.squads (name, owner_id, conversation_id) values ('اختبار','{a}','{conv}') returning id")[0]["id"]
    sql(f"insert into public.squad_members (squad_id, user_id, role) values ('{sq}','{a}','owner'),('{sq}','{b}','member')")
    sql(f"delete from public.push_dispatch where user_id='{b}'")
    sql(f"insert into public.group_messages (conversation_id, sender_id, body) values ('{conv}','{a}','أهلا بالشلة')")
    chk("group message pushes to other members only", cnt(b, "group") == 1 and cnt(a) == 0)
finally:
    sql(f"delete from public.push_dispatch where user_id in ('{a}','{b}'); delete from public.direct_messages where sender_id in ('{a}','{b}'); delete from public.message_requests where sender_id in ('{a}','{b}'); delete from public.muted_users where muter_id in ('{a}','{b}'); delete from public.blocks where blocker_id in ('{a}','{b}'); delete from public.push_tokens where user_id in ('{a}','{b}')")
    if sq: sql(f"delete from public.group_messages where sender_id in ('{a}','{b}'); delete from public.squad_members where squad_id='{sq}'; delete from public.squads where id='{sq}'")
    for u in (a, b): req("DELETE", f"https://{P}.supabase.co/auth/v1/admin/users/{u}", None, {"apikey": SV, "authorization": "Bearer " + SV})
print(f"{sum(res)}/{len(res)} passed")
