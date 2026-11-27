"""Stream D test: comments/voice comments -> notifications + push. Cleans up."""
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
a, b = mk("ca"), mk("cb")
res = []
def chk(n, ok): res.append(bool(ok)); print(("PASS " if ok else "FAIL ") + n)
post = None
try:
    tok = f"ExponentPushToken[wqc{random.randint(10**5,10**6)}]"
    sql(f"insert into public.push_tokens (user_id, recipient_id, token, platform) values ('{b}','{b}','{tok}','android')")
    post = sql(f"insert into public.posts (author_id, body) values ('{b}','منشور اختبار') returning id")[0]["id"]
    c1 = sql(f"insert into public.comments (post_id, author_id, audio_path) values ('{post}','{a}','{a}/test.m4a') returning id")[0]["id"]
    n = sql(f"select kind, payload from public.notifications where recipient_id='{b}'")
    chk("voice comment notifies the post author", len(n) == 1 and n[0]["kind"] == "comment" and n[0]["payload"].get("audio") is True)
    chk("notification text labels the voice comment", n and "تعليق صوتي" in n[0]["payload"]["text"])
    chk("comment notification queued a push", sql(f"select count(*) c from public.push_dispatch where user_id='{b}'")[0]["c"] == 1)
    sql(f"insert into public.comments (post_id, author_id, body) values ('{post}','{b}','تعليقي على نفسي')")
    chk("own comment on own post creates no notification", sql(f"select count(*) c from public.notifications where recipient_id='{b}'")[0]["c"] == 1)
    sql(f"insert into public.comments (post_id, author_id, parent_id, body) values ('{post}','{b}','{c1}','رد')")
    r = sql(f"select kind from public.notifications where recipient_id='{a}'")
    chk("reply notifies the parent comment author", len(r) == 1 and r[0]["kind"] == "reply")
    sql(f"insert into public.muted_users (muter_id, muted_user_id) values ('{b}','{a}')")
    sql(f"insert into public.comments (post_id, author_id, body) values ('{post}','{a}','تاني')")
    chk("muted commenter creates no new notification", sql(f"select count(*) c from public.notifications where recipient_id='{b}'")[0]["c"] == 1)
finally:
    sql(f"delete from public.push_dispatch where user_id in ('{a}','{b}'); delete from public.notifications where recipient_id in ('{a}','{b}'); delete from public.muted_users where muter_id in ('{a}','{b}'); delete from public.push_tokens where user_id in ('{a}','{b}')")
    if post: sql(f"delete from public.comments where post_id='{post}'; delete from public.posts where id='{post}'")
    for u in (a, b): req("DELETE", f"https://{P}.supabase.co/auth/v1/admin/users/{u}", None, {"apikey": SV, "authorization": "Bearer " + SV})
print(f"{sum(res)}/{len(res)} passed")
