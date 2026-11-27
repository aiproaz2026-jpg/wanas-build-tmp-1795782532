#!/usr/bin/env python3
"""Audio features e2e: voice post, picked audio file (mp3/wav/m4a/ogg), voice comment, cross-user playback via signed URL, music library."""
import sys,os,json,random,urllib.request
sys.path.insert(0,os.path.dirname(__file__))
from api_e2e_lib import *
import wave,io,struct,math
def wav(sec=1):
    b=io.BytesIO();w=wave.open(b,"wb");w.setnchannels(1);w.setsampwidth(2);w.setframerate(16000)
    w.writeframes(b"".join(struct.pack("<h",int(8000*math.sin(i/10))) for i in range(16000*sec)));w.close();return b.getvalue()
res=[]
def chk(n,ok,info=""):
    res.append((n,ok));print(("PASS " if ok else "FAIL ")+n,"" if ok else info)
a_id,a_tok=newuser("a");b_id,b_tok=newuser("b");A=U(a_id,a_tok);Bu=U(b_id,b_tok)
def up(u,name,mime,data):
    s,r=u.upload(name,mime,data); return s,r
def signed(u,path):
    s,r=req("POST",f"{B}/storage/v1/object/sign/chat-media/{path}",{"expiresIn":600},u.h)
    if s!=200: return s,None
    url=B+"/storage/v1"+r["signedURL"].replace("/storage/v1","") if r["signedURL"].startswith("/") else r["signedURL"]
    try:
        with urllib.request.urlopen(url,timeout=30) as x: return x.status,x.read()
    except Exception as e: return 0,str(e).encode()
data={"voice m4a":("v.m4a","audio/mp4",os.urandom(40000)),"picked mp3":("song.mp3","audio/mpeg",b"ID3"+os.urandom(3_000_000)),"picked wav":("a.wav","audio/wav",wav(2)),"picked ogg":("a.ogg","audio/ogg",b"OggS"+os.urandom(20000)),"picked aac":("a.aac","audio/aac",os.urandom(20000)),"picked flac":("a.flac","audio/flac",b"fLaC"+os.urandom(20000)),"picked x-m4a":("a.m4a","audio/x-m4a",os.urandom(20000)),"picked 3gp":("a.3gp","audio/3gpp",os.urandom(20000)),"picked 15MB mp3":("big.mp3","audio/mpeg",os.urandom(15_000_000))}
paths={}
for k,(n,m,d) in data.items():
    s,r=up(A,n,m,d)
    ok=200<=s<300
    chk("upload "+k,ok,f"{s} {str(r)[:160]}")
    if ok:
        p=r["Key"].split("/",1)[1] if "Key" in r else None; paths[k]=(p,d)
for k,(p,d) in paths.items():
    s,body=signed(Bu,p)
    chk("B plays A "+k+" (signed url, bytes match)",s==200 and body==d,f"{s}")
vp=paths["voice m4a"][0]
s,r=A.post("posts",{"author_id":a_id,"body":"","media_type":"audio","media_url":vp,"audience":"public"});chk("voice post insert",200<=s<300,str(r)[:150])
pid=r[0]["id"] if 200<=s<300 else None
s,r=A.post("posts",{"author_id":a_id,"body":"my song","media_type":"audio","media_url":paths["picked mp3"][0],"music":{"title":"x"},"audience":"public"});chk("audio-file post insert",200<=s<300,str(r)[:150])
s,r=Bu.get("posts",f"select=id,media_type,media_url&id=eq.{pid}");chk("B lists voice post",s==200 and len(r)==1 and r[0]["media_type"]=="audio",str(r)[:120])
s,r=Bu.upload("c.m4a","audio/mp4",os.urandom(10000));cp=r["Key"].split("/",1)[1]
s,r=Bu.post("comments",{"post_id":pid,"author_id":b_id,"audio_path":cp});chk("voice comment insert",200<=s<300,str(r)[:150])
s,r=A.get("comments",f"select=id,audio_path&post_id=eq.{pid}");chk("A lists voice comment",s==200 and len(r)==1 and r[0]["audio_path"]==cp,str(r)[:120])
s,body=signed(A,cp);chk("A plays B's voice comment",s==200 and len(body)==10000,str(s))
# story with audio picked
import datetime
s,r=A.post("stories",{"user_id":a_id,"media_url":paths["picked wav"][0],"media_type":"audio","expires_at":(datetime.datetime.utcnow()+datetime.timedelta(hours=24)).isoformat()+"Z"});chk("audio story insert",200<=s<300,str(r)[:150])
# music library (Deezer)
try:
    j=json.load(urllib.request.urlopen("https://api.deezer.com/search?q=arabic&limit=5",timeout=15));pv=j["data"][0]["preview"]
    x=urllib.request.urlopen(pv,timeout=20);b=x.read(2000)
    chk("music library: search + preview streams",len(j["data"])>0 and x.status==200 and len(b)>1000)
except Exception as e: chk("music library",False,str(e))
s,r=A.post("posts",{"author_id":a_id,"body":"m","music":{"title":"t","artist":"a","preview":"https://x/y.mp3","artwork":None,"id":"1"},"audience":"public"});chk("post with library music",200<=s<300,str(r)[:150])
sql(f"delete from public.comments where author_id in ('{a_id}','{b_id}'); delete from public.posts where author_id in ('{a_id}','{b_id}'); delete from public.stories where user_id in ('{a_id}','{b_id}');")
bad=[n for n,o in res if not o];print(f"{len(res)-len(bad)}/{len(res)} passed");print("FAILED:",bad);sys.exit(1 if bad else 0)
