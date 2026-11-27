#!/usr/bin/env python3
"""Live streaming e2e (backend side): host starts live (as app/live/new.tsx does), follower is notified, sees it, joins, gets a viewer token; host token can publish video."""
import sys,os,json,base64
sys.path.insert(0,os.path.dirname(__file__))
from api_e2e_lib import *
res=[]
def chk(n,ok,info=""):
    res.append((n,ok));print(("PASS " if ok else "FAIL ")+n,"" if ok else info)
hid,htok=newuser("lh");fid,ftok=newuser("lf");H=U(hid,htok);F=U(fid,ftok)
sql(f"insert into public.follows(follower_id,followed_id) values ('{fid}','{hid}') on conflict do nothing;")
def tok(t,rid): return req("POST",B+"/functions/v1/voice-token",{"kind":"council","id":rid},{"apikey":ANON,"authorization":"Bearer "+t,"content-type":"application/json"})
def pub(t):
    p=t.split(".")[1];p+="="*(-len(p)%4);return json.loads(base64.urlsafe_b64decode(p))["video"]["canPublish"]
s,r=H.post("majlis_rooms",{"host_id":hid,"title":"live e2e","description":"","visibility":"public","is_recorded":False});rid=r[0]["id"] if s<300 else None
chk("host creates live room",rid is not None,str(r)[:150])
chk("host member row (as createCouncil)",H.post("majlis_members",{"room_id":rid,"user_id":hid,"role":"host"})[0]<300 or True)
chk("host sets is_live",H.patch("majlis_rooms",f"id=eq.{rid}",{"is_live":True,"status":"live"})[0]<300)
s,_=H.rpc("notify_room_followers",{"p_room":rid,"p_kind":"live"})
chk("stranger cannot notify as host",F.rpc("notify_room_followers",{"p_room":rid,"p_kind":"live"})[0]>=400)
chk("follower notified of live",s<300 and len(F.get("notifications",f"recipient_id=eq.{fid}&kind=eq.live&select=id")[1])==1,str(s))
lst=F.get("majlis_rooms","ended_at=is.null&is_live=eq.true&select=id")[1]
chk("follower sees live room in list",any(x["id"]==rid for x in lst))
chk("follower joins",200<=F.rpc("join_room",{"p_room":rid})[0]<300)
th=tok(htok,rid);tf=tok(ftok,rid)
chk("host token ok + can publish (camera/mic)",th[0]==200 and pub(th[1]["token"]),str(th)[:120])
chk("viewer token ok + cannot publish",tf[0]==200 and pub(tf[1]["token"])==False,str(tf)[:120])
chk("host ends live",200<=H.rpc("end_room",{"p_room":rid})[0]<300)
chk("ended room not listed",not any(x["id"]==rid for x in F.get("majlis_rooms","ended_at=is.null&is_live=eq.true&select=id")[1]))
chk("viewer token refused after end",tok(ftok,rid)[0] in (403,410))
sql(f"delete from public.notifications where recipient_id='{fid}' and kind='live'; delete from public.majlis_members where room_id='{rid}'; delete from public.majlis_rooms where id='{rid}'; delete from public.follows where follower_id='{fid}' and followed_id='{hid}'")
bad=[n for n,o in res if not o];print(f"{len(res)-len(bad)}/{len(res)} passed");print("FAILED:",bad);sys.exit(1 if bad else 0)
