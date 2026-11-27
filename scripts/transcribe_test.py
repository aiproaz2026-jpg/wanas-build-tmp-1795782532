#!/usr/bin/env python3
import os,sys,json,random
D=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(D,'api_e2e.py')).read().split("res=[]")[0].replace("os.path.dirname(__file__)","D"))
f=sys.argv[1] if len(sys.argv)>1 else "/tmp/t.m4a"
a,at=newuser("ta");b,bt=newuser("tb");A=U(a,at);Bu=U(b,bt)
data=open(f,"rb").read()
s,r=A.upload("v.m4a","audio/mp4",data);print("upload",s)
path=r["Key"].split("/",1)[1] if isinstance(r,dict) and "Key" in r else None
print("path",path)
for who,u in (("owner",A),("stranger",Bu)):
    s,r=req("POST",B+"/functions/v1/transcribe",{"path":path},{"apikey":ANON,"authorization":"Bearer "+u.tok});print(who,s,json.dumps(r,ensure_ascii=False)[:300])
s,r=req("POST",B+"/functions/v1/transcribe",{"path":path},{"apikey":ANON,"authorization":"Bearer "+A.tok});print("again(cache)",s,json.dumps(r,ensure_ascii=False)[:200])
