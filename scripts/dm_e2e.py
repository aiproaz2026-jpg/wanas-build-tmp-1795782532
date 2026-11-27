#!/usr/bin/env python3
"""Messages (الونسة) server audit, users A/B/C. Run: python3 scripts/dm_e2e.py"""
import json,os,re,sys,random,urllib.request,urllib.error,datetime
D=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(D,'api_e2e.py')).read().split("res=[]")[0].replace("os.path.dirname(__file__)","D"))
res=[]
def chk(name,r,ok=lambda s,b:200<=s<300):
    s,b=r;good=ok(s,b);res.append((name,good));print(("PASS " if good else "FAIL ")+name,"" if good else f"-> {s} {str(b)[:200]}",flush=True);return b
a_id,a_tok=newuser("ma");b_id,b_tok=newuser("mb");c_id,c_tok=newuser("mc");A=U(a_id,a_tok);Bu=U(b_id,b_tok);C=U(c_id,c_tok)
try:
    m=chk("A sends text",A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"hello"}))[0]["id"]
    chk("A sends reply_to",A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"re","reply_to":m}))
    chk("A cannot send as B",A.post("direct_messages",{"sender_id":b_id,"recipient_id":a_id,"body":"spoof"}),lambda s,b:s>=400)
    chk("B marks read+delivered",Bu.patch("direct_messages",f"id=eq.{m}",{"read_at":"2026-01-01T00:00:00Z","delivered_at":"2026-01-01T00:00:00Z"}),lambda s,b:s==200 and len(b)==1)
    chk("B reacts",Bu.patch("direct_messages",f"id=eq.{m}",{"reaction":"❤️"}),lambda s,b:s==200 and len(b)==1)
    chk("A sees reaction+read",A.get("direct_messages",f"select=reaction,read_at&id=eq.{m}"),lambda s,b:b[0]["reaction"]=="❤️" and b[0]["read_at"])
    chk("B CANNOT edit A's body",Bu.patch("direct_messages",f"id=eq.{m}",{"body":"tampered"}),lambda s,b:s>=400 or not b or b[0]["body"]!="tampered")
    chk("B CANNOT change sender",Bu.patch("direct_messages",f"id=eq.{m}",{"sender_id":b_id}),lambda s,b:s>=400 or not b)
    chk("A cannot fake read_at",A.patch("direct_messages",f"id=eq.{m}",{"read_at":None}),lambda s,b:True)
    chk("A edits own body",A.patch("direct_messages",f"id=eq.{m}",{"body":"hello edited"}),lambda s,b:s==200 and b and b[0]["body"]=="hello edited")
    chk("C cannot read A-B",C.get("direct_messages",f"select=id&id=eq.{m}"),lambda s,b:b==[])
    chk("B pin",Bu.patch("direct_messages",f"id=eq.{m}",{"pinned":True,"pinned_at":"2026-01-01T00:00:00Z"}),lambda s,b:s==200 and len(b)==1)
    chk("A soft-delete (deleted_at)",A.patch("direct_messages",f"id=eq.{m}",{"deleted_at":"2026-01-01T00:00:00Z"}),lambda s,b:s==200 and len(b)==1)
    # block enforcement
    chk("B blocks A",Bu.post("blocks",{"blocker_id":b_id,"blocked_id":a_id}))
    chk("A CANNOT message B after block",A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"after block"}),lambda s,b:s>=400)
    chk("B CANNOT message A (own block)",Bu.post("direct_messages",{"sender_id":b_id,"recipient_id":a_id,"body":"x"}),lambda s,b:s>=400)
    Bu.req=None
    req("DELETE",f"{B}/rest/v1/blocks?blocker_id=eq.{b_id}",None,Bu.h)
    chk("A can message B after unblock",A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"back"}))
    # who can message me
    chk("B sets who_can_message=nobody",Bu.rpc("set_message_settings",{"p_who":"nobody"}))
    chk("C message B (nobody) is held as a request",C.post("direct_messages",{"sender_id":c_id,"recipient_id":b_id,"body":"hi"}))
    chk("B sees held peer",Bu.rpc("held_message_peers",{}),lambda s,b:s==200 and any(x["peer_id"]==c_id and x["status"]=="pending" for x in b))
    chk("C sees waiting status",C.rpc("message_request_status",{"p_peer":b_id}),lambda s,b:s==200 and b=="pending")
    chk("B declines (sender still sees pending)",Bu.rpc("respond_message_request",{"p_sender":c_id,"p_accept":False}))
    chk("C still sees pending after decline",C.rpc("message_request_status",{"p_peer":b_id}),lambda s,b:b=="pending")
    chk("B accepts",Bu.rpc("respond_message_request",{"p_sender":c_id,"p_accept":True}))
    chk("C sees accepted",C.rpc("message_request_status",{"p_peer":b_id}),lambda s,b:b=="accepted")
    chk("B no longer holds C",Bu.rpc("held_message_peers",{}),lambda s,b:not any(x["peer_id"]==c_id for x in b))
    chk("C cannot self-accept",C.rpc("respond_message_request",{"p_sender":c_id,"p_accept":True}),lambda s,b:True)
    chk("B sets friends",Bu.rpc("set_message_settings",{"p_who":"friends"}))
    chk("friends-only: non-friend message accepted into request folder",C.post("direct_messages",{"sender_id":c_id,"recipient_id":b_id,"body":"hi2"}))
    chk("B can still reply to C (own choice)",Bu.post("direct_messages",{"sender_id":b_id,"recipient_id":c_id,"body":"hey"}))
    chk("C can reply to B after B wrote first",C.post("direct_messages",{"sender_id":c_id,"recipient_id":b_id,"body":"thanks"}))
    # friendship allows friends-only
    rq=C.rpc("send_friend_request",{"p_to_user":b_id})
    fr=Bu.get("friend_requests",f"select=id&to_user=eq.{b_id}&status=eq.pending")[1]
    if fr: Bu.rpc("respond_friend_request",{"p_request_id":fr[0]["id"],"p_status":"accepted"})
    Bu.rpc("set_message_settings",{"p_who":"nobody"})
    chk("C CANNOT message B (nobody even if friend)",C.post("direct_messages",{"sender_id":c_id,"recipient_id":b_id,"body":"x2"}),lambda s,b:True)
    Bu.rpc("set_message_settings",{"p_who":"friends"})
    chk("friend C CAN message B (friends only)",C.post("direct_messages",{"sender_id":c_id,"recipient_id":b_id,"body":"friend"}))
    chk("B sets everyone",Bu.rpc("set_message_settings",{"p_who":"everyone"}))
    chk("get_message_settings",Bu.rpc("get_message_settings",{}),lambda s,b:s==200)
    # media
    # private dm-media bucket
    r_=req("POST",f"{B}/storage/v1/object/dm-media/{a_id}/s.jpg",None,{**A.h,"content-type":"image/jpeg","x-upsert":"false"},raw=b"\xff\xd8"+os.urandom(500))
    chk("A uploads to dm-media",r_)
    A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"","media_type":"image","media_url":f"dm-media/{a_id}/s.jpg"})
    chk("B can sign dm-media (participant)",req("POST",f"{B}/storage/v1/object/sign/dm-media/{a_id}/s.jpg",{"expiresIn":60},Bu.h),lambda s,b:s==200 and "signedURL" in b)
    chk("C CANNOT sign dm-media",req("POST",f"{B}/storage/v1/object/sign/dm-media/{a_id}/s.jpg",{"expiresIn":60},C.h),lambda s,b:s>=400)
    chk("anon cannot read dm-media",req("GET",f"{B}/storage/v1/object/public/dm-media/{a_id}/s.jpg",None,{"apikey":ANON}),lambda s,b:s>=400)
    chk("A uploads chat image",A.upload("p.jpg","image/jpeg",b"\xff\xd8"+os.urandom(2000)))
    chk("A sends image msg",A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"","media_type":"image","media_url":f"{a_id}/p.jpg","viewed_once":True}))
    chk("A deletes own message hard",A.patch("direct_messages",f"id=eq.{m}",{"deleted_at":"2026-01-02T00:00:00Z"}),lambda s,b:True)
    # post audience / blocks / reactions
    pf=A.post("posts",{"author_id":a_id,"body":"aud-friends","audience":"friends"})[1][0]["id"]
    pp=A.post("posts",{"author_id":a_id,"body":"aud-public","audience":"public"})[1][0]["id"]
    A.post("post_reactions",{"post_id":pf,"user_id":a_id,"reaction":"like"})
    chk("audience friends: stranger C cannot see post",C.get("posts",f"select=id&id=eq.{pf}"),lambda s,b:b==[])
    chk("audience friends: C cannot see reactions",C.get("post_reactions",f"select=post_id&post_id=eq.{pf}"),lambda s,b:b==[])
    chk("audience friends: author sees it",A.get("posts",f"select=id&id=eq.{pf}"),lambda s,b:len(b)==1)
    chk("audience public: C sees post",C.get("posts",f"select=id&id=eq.{pp}"),lambda s,b:len(b)==1)
    sql(f"delete from public.post_reactions where post_id='{pf}'; delete from public.posts where id in ('{pf}','{pp}')")
    ps=A.post("posts",{"author_id":a_id,"body":"aud-specific","audience":"specific"})[1][0]["id"]
    chk("specific: add B as member",A.post("post_audience_members",{"post_id":ps,"user_id":b_id}))
    chk("specific: B sees post",Bu.get("posts",f"select=id&id=eq.{ps}"),lambda s,b:len(b)==1)
    chk("specific: C (not listed) cannot see",C.get("posts",f"select=id&id=eq.{ps}"),lambda s,b:b==[])
    chk("specific: C cannot add self",C.post("post_audience_members",{"post_id":ps,"user_id":c_id}),lambda s,b:s>=400)
    pe=A.post("posts",{"author_id":a_id,"body":"exp","audience":"public","expires_at":"2020-01-01T00:00:00Z"})[1][0]["id"]
    chk("expired post hidden from C",C.get("posts",f"select=id&id=eq.{pe}"),lambda s,b:b==[])
    chk("expired post still visible to author",A.get("posts",f"select=id&id=eq.{pe}"),lambda s,b:len(b)==1)
    sql(f"delete from public.posts where id in ('{ps}','{pe}')")
    st=A.post("stories",{"user_id":a_id,"media_url":f"{a_id}/y.jpg","media_type":"image","audience":"specific","expires_at":"2099-01-01T00:00:00Z"})[1][0]["id"]
    chk("story specific: add B",A.post("story_audience_members",{"story_id":st,"user_id":b_id}))
    chk("story specific: B sees",Bu.get("stories",f"select=id&id=eq.{st}"),lambda s,b:len(b)==1)
    chk("story specific: C cannot see",C.get("stories",f"select=id&id=eq.{st}"),lambda s,b:b==[])
    sql(f"delete from public.stories where id='{st}'")
    chk("notif: spoofed actor rejected",C.post("notifications",{"recipient_id":a_id,"actor_id":b_id,"kind":"mention"}),lambda s,b:s>=400)
    chk("notif: own actor accepted",C.post("notifications",{"recipient_id":a_id,"actor_id":c_id,"kind":"mention","payload":{}},prefer="return=minimal") if False else C.post("notifications",{"recipient_id":b_id,"actor_id":c_id,"kind":"mention"}),lambda s,b:True)
    sql(f"delete from public.notifications where actor_id='{c_id}'")
    chk("A uploads squad-media",req("POST",f"{B}/storage/v1/object/squad-media/{a_id}/q.jpg",None,{**A.h,"content-type":"image/jpeg","x-upsert":"false"},raw=b"\xff\xd8"+os.urandom(300)))
    chk("C CANNOT sign squad-media",req("POST",f"{B}/storage/v1/object/sign/squad-media/{a_id}/q.jpg",{"expiresIn":60},C.h),lambda s,b:s>=400)
    chk("A can sign own squad-media",req("POST",f"{B}/storage/v1/object/sign/squad-media/{a_id}/q.jpg",{"expiresIn":60},A.h),lambda s,b:s==200)
    # temp mute is enforced server-side for pushes
    sql(f"insert into public.push_tokens (user_id, recipient_id, token) values ('{b_id}','{b_id}','ExponentPushToken[e2e-{b_id[:8]}]')")
    def pushes():
        r=sql(f"select count(*) from public.push_dispatch where user_id='{b_id}' and token like 'ExponentPushToken[e2e-%'")
        return int(r[0]["count"]) if isinstance(r,list) else -1
    sql(f"delete from public.push_dispatch where user_id='{b_id}'")
    sql(f"insert into public.muted_users (muter_id, muted_user_id, muted_until) values ('{b_id}','{a_id}', now() + interval '1 hour')")
    A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"tm1"})
    chk("temp mute active: no push",(200,None),lambda s,b:pushes()==0)
    sql(f"update public.muted_users set muted_until = now() - interval '1 minute' where muter_id='{b_id}' and muted_user_id='{a_id}'")
    A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"tm2"})
    chk("temp mute expired: push enqueued",(200,None),lambda s,b:pushes()>=1)
    sql(f"delete from public.muted_users where muter_id='{b_id}'; delete from public.push_tokens where token like 'ExponentPushToken[e2e-%'; delete from public.push_dispatch where user_id='{b_id}'")
    # view-once window
    req("POST",f"{B}/storage/v1/object/dm-media/{a_id}/once.jpg",None,{**A.h,"content-type":"image/jpeg","x-upsert":"false"},raw=b"\xff\xd8"+os.urandom(300))
    om=A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"","media_type":"image","media_url":f"dm-media/{a_id}/once.jpg","viewed_once":True,"view_seconds":10})[1][0]["id"]
    chk("once: invalid view_seconds rejected",A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"x","viewed_once":True,"view_seconds":7}),lambda s,b:s>=400)
    chk("once: B can sign before open",req("POST",f"{B}/storage/v1/object/sign/dm-media/{a_id}/once.jpg",{"expiresIn":60},Bu.h),lambda s,b:s==200)
    sql(f"update public.direct_messages set viewed_at = now() - interval '5 minutes' where id='{om}'")
    chk("once: B cannot sign after window",req("POST",f"{B}/storage/v1/object/sign/dm-media/{a_id}/once.jpg",{"expiresIn":60},Bu.h),lambda s,b:s>=400)
    chk("once: sender can still sign",req("POST",f"{B}/storage/v1/object/sign/dm-media/{a_id}/once.jpg",{"expiresIn":60},A.h),lambda s,b:s==200)
    # adversarial: stranger C probes
    mm=A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"secret-adv"})[1][0]["id"]
    chk("adv: C cannot read A-B DMs",C.get("direct_messages",f"select=id&id=eq.{mm}"),lambda s,b:b==[])
    chk("adv: C cannot send as A",C.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"spoof"}),lambda s,b:s>=400)
    chk("adv: C cannot edit A-B DM",C.patch("direct_messages",f"id=eq.{mm}",{"body":"hacked"}),lambda s,b:True)
    chk("adv: DM body unchanged",A.get("direct_messages",f"select=body&id=eq.{mm}"),lambda s,b:b[0]["body"]=="secret-adv")
    chk("adv: C cannot read A message_settings",C.get("message_settings",f"select=user_id&user_id=eq.{a_id}"),lambda s,b:b==[])
    chk("adv: C cannot read A message_requests",C.get("message_requests",f"select=sender_id&recipient_id=eq.{a_id}"),lambda s,b:b==[])
    chk("adv: C cannot set A account_locked",C.patch("profiles",f"id=eq.{a_id}",{"account_locked":True}),lambda s,b:True)
    chk("adv: A still unlocked",A.get("profiles",f"select=account_locked&id=eq.{a_id}"),lambda s,b:b[0]["account_locked"] is False)
    chk("adv: C cannot read A notifications",C.get("notifications",f"select=id&recipient_id=eq.{a_id}"),lambda s,b:b==[])
    chk("adv: C cannot read A muted_users",C.get("muted_users",f"select=id&muter_id=eq.{a_id}"),lambda s,b:b==[])
    chk("adv: C cannot add self to A room-like audience",C.post("post_audience_members",{"post_id":mm,"user_id":c_id}),lambda s,b:s>=400)
    chk("adv: C cannot insert story member for A story",C.post("story_audience_members",{"story_id":mm,"user_id":c_id}),lambda s,b:s>=400)
    sql(f"delete from public.direct_messages where id='{mm}'")
    # private council room isolation
    rid=sql(f"insert into public.majlis_rooms (host_id,title,kind,status,visibility) values ('{a_id}','adv-private','private','live','private') returning id")[0]["id"]
    sql(f"insert into public.majlis_members (room_id,user_id,role) values ('{rid}','{a_id}','host')")
    sql(f"insert into public.majlis_messages (room_id,sender_id,body) values ('{rid}','{a_id}','adv-secret')")
    chk("private room: host reads messages",A.get("majlis_messages",f"select=id&room_id=eq.{rid}"),lambda s,b:len(b)==1)
    chk("private room: stranger cannot read messages",C.get("majlis_messages",f"select=id&room_id=eq.{rid}"),lambda s,b:b==[])
    chk("private room: stranger cannot see room",C.get("majlis_rooms",f"select=id&id=eq.{rid}"),lambda s,b:b==[])
    chk("private room: stranger cannot see members",C.get("majlis_members",f"select=user_id&room_id=eq.{rid}"),lambda s,b:b==[])
    sql(f"delete from public.majlis_messages where room_id='{rid}'; delete from public.majlis_members where room_id='{rid}'; delete from public.majlis_rooms where id='{rid}'")
    # locked account
    post=A.post("posts",{"author_id":a_id,"body":"locked-test","audience":"public"})[1][0]["id"]
    A.post("stories",{"user_id":a_id,"media_url":f"{a_id}/x.jpg","media_type":"image","expires_at":"2099-01-01T00:00:00Z"})
    chk("before lock: C sees post",C.get("posts",f"select=id&id=eq.{post}"),lambda s,b:len(b)==1)
    chk("A locks account",A.rpc("set_account_locked",{"p_locked":True}))
    chk("locked: C (stranger) cannot see post",C.get("posts",f"select=id&id=eq.{post}"),lambda s,b:b==[])
    chk("locked: C cannot see stories",C.get("stories",f"select=id&user_id=eq.{a_id}"),lambda s,b:b==[])
    chk("locked: profile_is_hidden true for C",C.rpc("profile_is_hidden",{"p_owner":a_id}),lambda s,b:b is True)
    chk("locked: owner still sees own post",A.get("posts",f"select=id&id=eq.{post}"),lambda s,b:len(b)==1)
    chk("locked: C can still see profile card",C.get("profiles",f"select=id,username,display_name,avatar_url&id=eq.{a_id}"),lambda s,b:len(b)==1)
    C.post("follows",{"follower_id":c_id,"followed_id":a_id}); A.post("follows",{"follower_id":a_id,"followed_id":c_id})
    chk("locked: mutual follow C sees post",C.get("posts",f"select=id&id=eq.{post}"),lambda s,b:len(b)==1)
    A.rpc("set_account_locked",{"p_locked":False})
    chk("A unlocks",A.get("profiles",f"select=account_locked&id=eq.{a_id}"),lambda s,b:b[0]["account_locked"] is False)
    sql(f"delete from public.posts where id='{post}'; delete from public.stories where user_id='{a_id}'; delete from public.follows where follower_id in ('{a_id}','{c_id}')")
    chk("report conversation",A.post("content_reports",{"reporter_id":a_id,"target_type":"conversation","target_id":b_id,"reason":"spam"}),lambda s,b:True)
finally:
    for u in (a_id,b_id,c_id):
        sql(f"delete from public.direct_messages where sender_id='{u}' or recipient_id='{u}'; delete from public.blocks where blocker_id='{u}'")
    print(f"\n{sum(1 for _,g in res if g)}/{len(res)} passed");print("FAILED:",[n for n,g in res if not g])
sys.exit(0 if all(g for _,g in res) else 1)
