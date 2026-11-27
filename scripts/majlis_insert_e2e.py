#!/usr/bin/env python3
"""Checks migration 1536 (member INSERT hardening). Run only while 1536 is applied."""
import sys,os
sys.path.insert(0,os.path.dirname(__file__))
from api_e2e_lib import *
res=[]
def chk(n,ok,info=""):
    res.append((n,ok));print(("PASS " if ok else "FAIL ")+n,"" if ok else info)
users={k:newuser(k) for k in ["h","o","i","p"]}
U_={k:U(*v) for k,v in users.items()};ID={k:v[0] for k,v in users.items()}
def mk(vis):
    s,r=U_["h"].post("majlis_rooms",{"host_id":ID["h"],"title":"e2e ins","description":"d","is_live":True,"audio_provider":"livekit","audio_channel":"x","is_recorded":False,"speaker_slots":3,"visibility":vis})
    return r[0]["id"] if s<300 else None
pub=mk("public");prv=mk("private")
ins=lambda k,room,role:U_[k].post("majlis_members",{"room_id":room,"user_id":ID[k],"role":role})[0]
chk("host row insert at creation",ins("h",pub,"host")<300 and ins("h",prv,"host")<300)
ins("o",pub,"host");chk("stranger self-insert as host never gets host (trigger/policy)",sql(f"select role from public.majlis_members where room_id='{pub}' and user_id='{ID['o']}'")[0:1] in ([],[{'role':'listener'}]))
chk("stranger cannot self-insert as cohost",ins("o",pub,"moderator")>=400)
chk("stranger cannot direct-insert into private",ins("o",prv,"listener")>=400)
chk("listener direct insert in public ok",ins("p",pub,"listener")<300)
chk("join_room public works",U_["i"].rpc("join_room",{"p_room":pub})[0]<300)
chk("join_room private refused uninvited",U_["i"].rpc("join_room",{"p_room":prv})[0]>=400)
U_["h"].rpc("invite_to_room",{"p_room":prv,"p_target":ID["i"]})
chk("join_room private ok when invited",U_["i"].rpc("join_room",{"p_room":prv})[0]<300)
sql(f"delete from public.majlis_rooms where id in ('{pub}','{prv}');")
print(sum(1 for _,o in res if o),"/",len(res));sys.exit(0 if all(o for _,o in res) else 1)
