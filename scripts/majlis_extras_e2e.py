#!/usr/bin/env python3
"""Majlis extras e2e: private/followers-only rooms, invites, Q&A, highlights."""
import sys,os
sys.path.insert(0,os.path.dirname(__file__))
from api_e2e_lib import *
res=[]
def chk(n,ok,info=""):
    res.append((n,ok));print(("PASS " if ok else "FAIL ")+n,"" if ok else info)
users={k:newuser(k) for k in ["h","m","f","o","i"]}
U_={k:U(*v) for k,v in users.items()};ID={k:v[0] for k,v in users.items()}
def rpc(k,fn,**a): return U_[k].rpc(fn,{("p_"+x):v for x,v in a.items()})
def ok(r): return 200<=r[0]<300
def denied(r): return r[0]>=400
def mk(vis,settings):
    s,r=U_["h"].post("majlis_rooms",{"host_id":ID["h"],"title":"e2e extras","description":"d","is_live":True,"audio_provider":"livekit","audio_channel":"x","is_recorded":False,"speaker_slots":3,"visibility":vis,"settings":settings})
    return r[0]["id"] if s<300 else None
rooms=[]
r1=mk("private",{});rooms.append(r1);chk("create private room",r1 is not None)
chk("host joins",ok(rpc("h","join_room",room=r1)))
chk("stranger cannot join private",denied(rpc("o","join_room",room=r1)))
chk("stranger cannot read private room",U_["o"].get("majlis_rooms",f"id=eq.{r1}&select=id")[1]==[])
chk("listener cannot invite",denied(rpc("o","invite_to_room",room=r1,target=ID["i"])))
chk("host invites",ok(rpc("h","invite_to_room",room=r1,target=ID["i"])))
chk("invitee can read room",len(U_["i"].get("majlis_rooms",f"id=eq.{r1}&select=id")[1])==1)
chk("invitee joins private",ok(rpc("i","join_room",room=r1)))
chk("invite cannot be self-inserted",denied(U_["o"].post("majlis_invites",{"room_id":r1,"user_id":ID["o"],"invited_by":ID["o"]})))
r2=mk("public",{"joinPolicy":"followers"});rooms.append(r2)
chk("host joins r2",ok(rpc("h","join_room",room=r2)))
chk("non-follower refused (followers only)",denied(rpc("o","join_room",room=r2)))
sql(f"insert into public.follows(follower_id,followed_id) values ('{ID['f']}','{ID['h']}') on conflict do nothing;")
chk("follower joins",ok(rpc("f","join_room",room=r2)))
chk("invited non-follower joins",ok(rpc("h","invite_to_room",room=r2,target=ID["i"])) and ok(rpc("i","join_room",room=r2)))
# Q&A
r3=mk("public",{});rooms.append(r3);rpc("h","join_room",room=r3);rpc("f","join_room",room=r3);rpc("o","join_room",room=r3)
chk("ask refused while qa off",denied(rpc("f","ask_question",room=r3,body="سؤال تجريبي")))
sql(f"update public.majlis_rooms set settings = settings || '{{\"qa\":true}}'::jsonb where id='{r3}';")
a=rpc("f","ask_question",room=r3,body="سؤال تجريبي");chk("ask works",ok(a))
q=a[1]["id"] if ok(a) else None
chk("short question refused",denied(rpc("f","ask_question",room=r3,body="؟")))
chk("outsider cannot ask",denied(rpc("i","ask_question",room=r3,body="مش في الغرفة")))
chk("vote",ok(rpc("o","vote_question",question=q)))
chk("votes=1",sql(f"select votes from public.majlis_questions where id='{q}'")[0]["votes"]==1)
chk("vote toggles off",rpc("o","vote_question",question=q)[1]["voted"]==False)
chk("listener cannot pick",denied(rpc("o","pick_question",question=q)))
chk("host picks",ok(rpc("h","pick_question",question=q)))
chk("picked visible",U_["o"].get("majlis_questions",f"id=eq.{q}&select=picked_at")[1][0]["picked_at"] is not None)
chk("listener cannot finish",denied(rpc("o","finish_question",question=q)))
chk("host finishes and hides",ok(rpc("h","finish_question",question=q,hide=True)) and U_["o"].get("majlis_questions",f"id=eq.{q}&select=id")[1]==[])
chk("direct insert of question refused",denied(U_["o"].post("majlis_questions",{"room_id":r3,"author_id":ID["o"],"body":"direct bypass"})))
# highlights
chk("listener cannot mark highlight",denied(rpc("o","mark_highlight",room=r3,label="x")))
chk("host marks highlight",ok(rpc("h","mark_highlight",room=r3,label="لحظة حلوة")))
chk("highlight readable",len(U_["o"].get("majlis_highlights",f"room_id=eq.{r3}&select=id")[1])==1)
# reminders: private scheduled room -> invitee gets it, follower does not; public -> follower gets it
sched=sql("select (now()+interval '5 minutes')::text t")[0]["t"]
s,r=U_["h"].post("majlis_rooms",{"host_id":ID["h"],"title":"e2e rem","description":"","visibility":"private","status":"scheduled","scheduled_at":sched,"reminder_minutes":10})
r4=r[0]["id"] if s<300 else None;rooms.append(r4)
sql(f"insert into public.follows(follower_id,followed_id) values ('{ID['f']}','{ID['h']}') on conflict do nothing;")
rpc("h","invite_to_room",room=r4,target=ID["i"])
sql(f"delete from public.notifications where kind='council' and (payload->>'council_id')='{r4}'")
sql(f"update public.majlis_rooms set reminded_at=null where id='{r4}'")
sql("select public.send_majlis_reminders()")
chk("private reminder reaches invitee",sql(f"select count(*) n from public.notifications where recipient_id='{ID['i']}' and (payload->>'council_id')='{r4}' and payload->>'reminder'='true'")[0]["n"]==1)
chk("private reminder not sent to follower",sql(f"select count(*) n from public.notifications where recipient_id='{ID['f']}' and (payload->>'council_id')='{r4}' and payload->>'reminder'='true'")[0]["n"]==0)
sql(f"delete from public.notifications where (payload->>'council_id')='{r4}'")
for r in rooms:
    sql(f"delete from public.majlis_invites where room_id='{r}'; delete from public.majlis_members where room_id='{r}'; delete from public.majlis_rooms where id='{r}';")
sql(f"delete from public.follows where follower_id='{ID['f']}' and followed_id='{ID['h']}';")
bad=[n for n,o in res if not o];print(f"{len(res)-len(bad)}/{len(res)} passed");print("FAILED:",bad);sys.exit(1 if bad else 0)
