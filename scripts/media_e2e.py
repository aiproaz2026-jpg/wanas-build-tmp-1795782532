#!/usr/bin/env python3
"""media-sign (multi-provider storage) e2e. Works without B2 secrets (checks the not-configured path); with secrets also does a real PUT + ranged GET."""
import sys,os,urllib.request,urllib.error
sys.path.insert(0,os.path.dirname(__file__))
from api_e2e_lib import *
FN=B+"/functions/v1/media-sign"
res=[]
def chk(n,ok,info=""):
    res.append((n,ok));print(("PASS " if ok else "FAIL ")+n,"" if ok else info)
def call(tok,body,method="POST"):
    h={"content-type":"application/json","apikey":ANON}
    if tok: h["authorization"]="Bearer "+tok
    return req(method,FN,body,h)
a_id,a_tok=newuser("m")
s,r=call(None,{"action":"status"});chk("no auth rejected",s==401,f"{s} {r}")
s,r=call("junk",{"action":"status"});chk("bad token rejected",s==401,f"{s}")
s,r=call(a_tok,{"action":"status"});chk("status ok",s==200 and "big" in r,f"{s} {r}")
big=bool(r.get("big")) if isinstance(r,dict) else False
s,r=call(a_tok,{"action":"nope"});chk("unknown action 400",s==400)
s,r=call(a_tok,{"action":"put","size":-5,"mime":"audio/mp4","name":"x.m4a"});chk("bad size rejected",s in (400,503),f"{s} {r}")
class NoRedir(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**k): return None
op=urllib.request.build_opener(NoRedir)
def get(url,hdr=None):
    try:
        x=op.open(urllib.request.Request(url,headers=hdr or {}),timeout=30);return x.status,x.headers,x.read()
    except urllib.error.HTTPError as e: return e.code,e.headers,e.read()
s,h,b=get(FN+"?r=../../etc/passwd");chk("bad ref rejected",s==400,str(s))
s,h,b=get(FN+"?r=b2/not-a-uuid/x.mp3");chk("malformed uid ref rejected",s==400,str(s))
if big:
    data=os.urandom(5_000_000)
    s,r=call(a_tok,{"action":"put","size":len(data),"mime":"audio/mpeg","name":"t.mp3"});chk("put returns presigned url",s==200 and r["providers"][0]["ref"].startswith("b2/"+a_id),f"{s} {str(r)[:200]}")
    p=r["providers"][0]
    s2,_=req("PUT",p["url"],None,p["headers"],raw=data);chk("direct PUT to B2",200<=s2<300,f"{s2} {_}")
    s,h,b=get(FN+"?r="+p["ref"]);chk("GET redirects to presigned url",s==302 and "X-Amz-Signature" in h.get("Location",""),f"{s}")
    loc=h.get("Location","")
    rq=urllib.request.Request(loc,headers={"Range":"bytes=100-199"})
    x=urllib.request.urlopen(rq,timeout=30);chk("range request works (seek)",x.status==206 and x.read()==data[100:200],str(x.status))
    x=urllib.request.urlopen(loc,timeout=60);chk("full download identical",x.read()==data)
    import time
    for label,mime,nm,mb in [("60MB audio","audio/mpeg","big.mp3",60),("80MB video","video/mp4","big.mp4",80),("290MB audio","audio/mpeg","huge.mp3",290)]:
        d=os.urandom(mb*1024*1024);t0=time.time()
        s,r=call(a_tok,{"action":"put","size":len(d),"mime":mime,"name":nm});pp=r["providers"][0] if s==200 else None
        chk(label+" put url",s==200,f"{s} {str(r)[:150]}")
        if not pp: continue
        s2,_=req("PUT",pp["url"],None,pp["headers"],raw=d);t1=time.time()
        chk(f"{label} upload ({len(d)//1048576}MB in {t1-t0:.1f}s)",200<=s2<300,f"{s2} {str(_)[:200]}")
        s,h,b=get(FN+"?r="+pp["ref"]);loc=h.get("Location","")
        x=urllib.request.urlopen(urllib.request.Request(loc,headers={"Range":f"bytes={len(d)-1000}-{len(d)-1}"}),timeout=60)
        chk(label+" tail range 206 matches",x.status==206 and x.read()==d[-1000:],str(x.status))
        t2=time.time();x=urllib.request.urlopen(loc,timeout=300);ok=(x.read()==d)
        chk(f"{label} full download identical ({time.time()-t2:.1f}s)",ok)
    s,r=call(a_tok,{"action":"put","size":3_000_000_000,"mime":"audio/mpeg","name":"huge.mp3"});chk("over 2GB rejected",s==400)
else:
    s,r=call(a_tok,{"action":"put","size":1000000,"mime":"audio/mpeg","name":"t.mp3"});chk("put without B2 config is a clean 503",s==503,f"{s} {r}")
    print("NOTE: B2 secrets not set; live PUT/Range tests skipped")
bad=[n for n,o in res if not o];print(f"{len(res)-len(bad)}/{len(res)} passed");print("FAILED:",bad);sys.exit(1 if bad else 0)
