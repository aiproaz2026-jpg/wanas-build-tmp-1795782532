#!/usr/bin/env python3
"""اختبار شامل من طرف مستخدمين جدد: python3 scripts/api_e2e.py  (بيقرأ PAT من ملف الـvault)."""
import json,os,re,sys,random,urllib.request,urllib.error,datetime
B="https://jsahypfghttityckdkpu.supabase.co"
ANON=re.search(r'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9[A-Za-z0-9._-]*',open(os.path.join(os.path.dirname(__file__),'..','app.config.ts')).read()).group(0)
PAT=open('/home/sandbox/.vault/supabase-access-token-c30c6f/password').read().strip()
def req(method,url,body=None,headers=None,raw=None):
    h={"content-type":"application/json"};h.update(headers or {})
    data=raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r=urllib.request.Request(url,data=data,method=method,headers=h)
    try:
        with urllib.request.urlopen(r,timeout=30) as x: t=x.read().decode();return x.status,(json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t=e.read().decode()
        try: return e.code,json.loads(t)
        except: return e.code,t
def sql(q): return req("POST","https://api.supabase.com/v1/projects/jsahypfghttityckdkpu/database/query",{"query":q},{"Authorization":"Bearer "+PAT})[1]
_SK=[None]
def _service_key():
    if _SK[0] is None:
        s,r=req("GET","https://api.supabase.com/v1/projects/jsahypfghttityckdkpu/api-keys?reveal=true",None,{"Authorization":"Bearer "+PAT})
        _SK[0]=next(k["api_key"] for k in r if k.get("name")=="service_role" or k.get("id")=="service_role")
    return _SK[0]
def newuser(tag):
    # admin create (email already confirmed) so test runs don't hit the signup email rate limit
    e=f"wq{tag}{random.randint(1000,99999)}@mailinator.com"
    k=_service_key()
    s,r=req("POST",B+"/auth/v1/admin/users",{"email":e,"password":"Wanas!Qa2026","email_confirm":True,"user_metadata":{"username":f"{tag}{random.randint(100,999)}"}},{"apikey":k,"authorization":"Bearer "+k})
    uid=r["id"]
    s,r=req("POST",B+"/auth/v1/token?grant_type=password",{"email":e,"password":"Wanas!Qa2026"},{"apikey":ANON})
    return uid,r["access_token"]
class U:
    def __init__(s,uid,tok): s.uid=uid;s.h={"apikey":ANON,"authorization":"Bearer "+tok,"prefer":"return=representation"};s.tok=tok
    def post(s,t,b,prefer=None,q=""): return req("POST",f"{B}/rest/v1/{t}{q}",b,{**s.h,**({"prefer":prefer} if prefer else {})})
    def get(s,t,q): return req("GET",f"{B}/rest/v1/{t}?{q}",None,s.h)
    def patch(s,t,q,b): return req("PATCH",f"{B}/rest/v1/{t}?{q}",b,s.h)
    def rpc(s,f,b): return req("POST",f"{B}/rest/v1/rpc/{f}",b,s.h)
    def upload(s,name,mime,data): return req("POST",f"{B}/storage/v1/object/chat-media/{s.uid}/{random.randint(1,10**6)}-{name}",None,{**s.h,"content-type":mime,"x-upsert":"false"},raw=data)
