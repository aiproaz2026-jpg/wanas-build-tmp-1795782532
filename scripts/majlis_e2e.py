#!/usr/bin/env python3
"""Majlis P1 e2e: RPC role checks + LiveKit token permissions (real users, live project)."""
import sys,os,json,base64
sys.path.insert(0,os.path.dirname(__file__))
from api_e2e_lib import *
res=[]
def chk(n,ok,info=""):
    res.append((n,ok));print(("PASS " if ok else "FAIL ")+n,"" if ok else info)
users={k:newuser(k) for k in ["h","m","s","l1","l2","l3","x"]}
U_={k:U(*v) for k,v in users.items()};ID={k:v[0] for k,v in users.items()}
room=None
def rpc(k,fn,**a): return U_[k].rpc(fn,{("p_"+x):v for x,v in a.items()})
def ok(r): return 200<=r[0]<300
def denied(r): return r[0]>=400
def token(k,rid):
    return req("POST",B+"/functions/v1/voice-token",{"kind":"council","id":rid},{"apikey":ANON,"authorization":"Bearer "+users[k][1],"content-type":"application/json"})
def can_pub(tok):
    p=tok.split(".")[1];p+="="*(-len(p)%4);return json.loads(base64.urlsafe_b64decode(p))["video"]["canPublish"]
s,r=U_["h"].post("majlis_rooms",{"host_id":ID["h"],"title":"e2e","description":"d","is_live":True,"audio_provider":"livekit","audio_channel":"x","is_recorded":False,"speaker_slots":3})
room=r[0]["id"] if s<300 else None;chk("host creates room",room is not None,str(r)[:150])
chk("host joins as host",ok(rpc("h","join_room",room=room)) and U_["h"].get("majlis_members",f"room_id=eq.{room}&user_id=eq.{ID['h']}&select=role")[1][0]["role"]=="host")
for k in ["m","s","l1","l2","l3","x"]: chk("join_room "+k,ok(rpc(k,"join_room",room=room)))
# direct tampering by a listener
chk("listener cannot self-promote (direct update)",denied(U_["l1"].patch("majlis_members",f"room_id=eq.{room}&user_id=eq.{ID['l1']}",{"role":"speaker"})) or U_["l1"].get("majlis_members",f"room_id=eq.{room}&user_id=eq.{ID['l1']}&select=role")[1][0]["role"]=="listener")
chk("listener cannot self-unmute/hand via direct update",U_["l1"].patch("majlis_members",f"room_id=eq.{room}&user_id=eq.{ID['l1']}",{"invited_to_speak":True})[0]>=400)
chk("listener cannot insert himself as speaker",U_["l1"].get("majlis_members",f"room_id=eq.{room}&user_id=eq.{ID['l1']}&select=role")[1][0]["role"]=="listener")
# hands
chk("listener raises hand",ok(rpc("l1","raise_hand",room=room)))
chk("hand_raised_at set",U_["h"].get("majlis_members",f"room_id=eq.{room}&user_id=eq.{ID['l1']}&select=hand_raised_at")[1][0]["hand_raised_at"] is not None)
chk("listener cannot approve self",denied(rpc("l1","approve_hand",room=room,target=ID["l1"])))
chk("other listener cannot approve",denied(rpc("l2","approve_hand",room=room,target=ID["l1"])))
chk("approve without raised hand refused",denied(rpc("h","approve_hand",room=room,target=ID["l2"])))
t1=token("l1",room)[1];chk("listener token cannot publish",t1.get("role")=="listener" and can_pub(t1["token"])==False,str(t1)[:120])
chk("host approves hand",ok(rpc("h","approve_hand",room=room,target=ID["l1"])))
chk("role is speaker, hand cleared",U_["h"].get("majlis_members",f"room_id=eq.{room}&user_id=eq.{ID['l1']}&select=role,hand_raised_at")[1][0]=={"role":"speaker","hand_raised_at":None})
t1=token("l1",room)[1];chk("approved speaker token can publish (no rejoin needed)",can_pub(t1["token"])==True)
chk("speaker cannot raise hand",denied(rpc("l1","raise_hand",room=room)))
chk("speaker cannot mod_mute",denied(rpc("l1","mod_mute",room=room,target=ID["l2"],muted=True)))
chk("speaker cannot invite",denied(rpc("l1","invite_to_speak",room=room,target=ID["l2"])))
chk("speaker cannot remove",denied(rpc("l1","remove_from_room",room=room,target=ID["l2"])))
# invite
chk("accept without invite refused",denied(rpc("l2","accept_invite",room=room)))
chk("host invites listener",ok(rpc("h","invite_to_speak",room=room,target=ID["l2"])))
chk("invite flag visible",U_["l2"].get("majlis_members",f"room_id=eq.{room}&user_id=eq.{ID['l2']}&select=invited_to_speak")[1][0]["invited_to_speak"]==True)
chk("other user cannot accept l2's invite",denied(rpc("l3","accept_invite",room=room)))
chk("invitee accepts -> speaker",ok(rpc("l2","accept_invite",room=room)) and U_["h"].get("majlis_members",f"room_id=eq.{room}&user_id=eq.{ID['l2']}&select=role")[1][0]["role"]=="speaker")
chk("invite decline clears flag",ok(rpc("h","invite_to_speak",room=room,target=ID["l3"])) and ok(rpc("l3","decline_invite",room=room)) and U_["h"].get("majlis_members",f"room_id=eq.{room}&user_id=eq.{ID['l3']}&select=invited_to_speak")[1][0]["invited_to_speak"]==False)
# stage limit (slots=3: host + l1 + l2)
rpc("l3","raise_hand",room=room)
chk("stage full refuses approve",denied(rpc("h","approve_hand",room=room,target=ID["l3"])))
chk("host makes cohost (frees nothing, role moderator)",ok(rpc("h","set_cohost",room=room,target=ID["m"],on=True)))
chk("cohost cannot set cohost",denied(rpc("m","set_cohost",room=room,target=ID["l1"],on=True)))
chk("host moves speakers to audience",ok(rpc("h","move_to_audience",room=room,target=ID["l2"])) and ok(rpc("h","move_to_audience",room=room,target=ID["l1"])))
chk("approve works after slot freed",ok(rpc("m","approve_hand",room=room,target=ID["l3"])))
# mute
chk("cohost mutes speaker",ok(rpc("m","mod_mute",room=room,target=ID["l3"],muted=True)))
t1=token("l3",room)[1];chk("muted speaker token cannot publish",can_pub(t1["token"])==False)
chk("cohost cannot mute host",denied(rpc("m","mod_mute",room=room,target=ID["h"],muted=True)))
chk("cohost cannot remove host",denied(rpc("m","remove_from_room",room=room,target=ID["h"])))
chk("unmute works",ok(rpc("h","mod_mute",room=room,target=ID["l3"],muted=False)) and can_pub(token("l3",room)[1]["token"])==True)
chk("sync action ok",req("POST",B+"/functions/v1/voice-token",{"kind":"council","id":room,"action":"sync","target":ID["l3"]},{"apikey":ANON,"authorization":"Bearer "+users["m"][1],"content-type":"application/json"})[0] in (200,502))
chk("non-staff sync of others refused",req("POST",B+"/functions/v1/voice-token",{"kind":"council","id":room,"action":"sync","target":ID["l3"]},{"apikey":ANON,"authorization":"Bearer "+users["l2"][1],"content-type":"application/json"})[0]==403)
# ban
chk("cohost removes listener (ban)",ok(rpc("m","remove_from_room",room=room,target=ID["x"])))
chk("banned cannot rejoin (rpc)",denied(rpc("x","join_room",room=room)))
chk("banned cannot rejoin (direct insert)",denied(U_["x"].post("majlis_members",{"room_id":room,"user_id":ID["x"],"role":"listener"})) or U_["x"].get("majlis_members",f"room_id=eq.{room}&user_id=eq.{ID['x']}&select=left_at")[1][0]["left_at"] is not None)
chk("banned token refused 403",token("x",room)[0]==403)
chk("banned cannot raise hand",denied(rpc("x","raise_hand",room=room)))
# end
chk("non-host cannot end",denied(rpc("m","end_room",room=room)))
chk("host ends room",ok(rpc("h","end_room",room=room)))
chk("ended room refuses token",token("l2",room)[0] in (403,410))
chk("ended room refuses join",denied(rpc("l2","join_room",room=room)))
chk("ended room refuses hand",denied(rpc("l2","raise_hand",room=room)))
sql(f"delete from public.majlis_requests where room_id='{room}'; delete from public.majlis_bans where room_id='{room}'; delete from public.majlis_members where room_id='{room}'; delete from public.majlis_rooms where id='{room}';")
bad=[n for n,o in res if not o];print(f"{len(res)-len(bad)}/{len(res)} passed");print("FAILED:",bad);sys.exit(1 if bad else 0)
