#!/usr/bin/env python3
"""اختبار شامل من طرف مستخدمين جدد: python3 scripts/api_e2e.py  (بيقرأ PAT من ملف الـvault)."""
import json,os,re,sys,random,urllib.request,urllib.error,datetime
B="https://jsahypfghttityckdkpu.supabase.co"
ANON=re.search(r'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9[A-Za-z0-9._-]*',open(os.path.join(os.path.dirname(__file__),'..','app.config.ts')).read()).group(0)
import secrets
QA_PW=os.environ.get("WANAS_QA_PASSWORD") or ("Wq1!"+secrets.token_urlsafe(12))  # عشوائية لكل تشغيل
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
    s,r=req("POST",B+"/auth/v1/admin/users",{"email":e,"password":QA_PW,"email_confirm":True,"user_metadata":{"username":f"{tag}{random.randint(100,999)}"}},{"apikey":k,"authorization":"Bearer "+k})
    uid=r["id"]
    s,r=req("POST",B+"/auth/v1/token?grant_type=password",{"email":e,"password":QA_PW},{"apikey":ANON})
    return uid,r["access_token"]
class U:
    def __init__(s,uid,tok): s.uid=uid;s.h={"apikey":ANON,"authorization":"Bearer "+tok,"prefer":"return=representation"};s.tok=tok
    def post(s,t,b,prefer=None,q=""): return req("POST",f"{B}/rest/v1/{t}{q}",b,{**s.h,**({"prefer":prefer} if prefer else {})})
    def get(s,t,q): return req("GET",f"{B}/rest/v1/{t}?{q}",None,s.h)
    def patch(s,t,q,b): return req("PATCH",f"{B}/rest/v1/{t}?{q}",b,s.h)
    def rpc(s,f,b): return req("POST",f"{B}/rest/v1/rpc/{f}",b,s.h)
    def upload(s,name,mime,data): return req("POST",f"{B}/storage/v1/object/chat-media/{s.uid}/{random.randint(1,10**6)}-{name}",None,{**s.h,"content-type":mime,"x-upsert":"false"},raw=data)
res=[]
def chk(name,r,ok=lambda s,b:200<=s<300):
    s,b=r;good=ok(s,b);res.append((name,good));print(("PASS " if good else "FAIL ")+name,"" if good else f"-> {s} {str(b)[:220]}");return b
a_id,a_tok=newuser("a");b_id,b_tok=newuser("b");A=U(a_id,a_tok);Bu=U(b_id,b_tok)
chk("profile auto-created",A.get("profiles",f"id=eq.{a_id}&select=id,username"),lambda s,b:s==200 and len(b)==1)
chk("profile update",A.patch("profiles",f"id=eq.{a_id}",{"bio":"hi","display_name":"Ahmed"}))
now=datetime.datetime.utcnow()
for n,m,d in [("image upload","image/jpeg",b"\xff\xd8"+os.urandom(30000)),("video upload","video/mp4",os.urandom(4_000_000)),("audio upload","audio/mp4",os.urandom(30000)),("pdf upload","application/pdf",b"%PDF-1.4\n"+os.urandom(2000))]:
    chk(n,A.upload("f."+m.split('/')[1],m,d))
p=chk("post text",A.post("posts",{"author_id":a_id,"body":"hello world","audience":"public"}))[0]["id"]
chk("post with audio",A.post("posts",{"author_id":a_id,"body":"x","media_type":"audio","media_url":f"{a_id}/x.m4a","music":{"title":"t"}}))
chk("post with pdf",A.post("posts",{"author_id":a_id,"body":"x","media_type":"file","media_url":f"{a_id}/x.pdf"}))
chk("story image",A.post("stories",{"user_id":a_id,"media_url":f"{a_id}/x.jpg","media_type":"image","expires_at":(now+datetime.timedelta(hours=24)).isoformat()+"Z"}))
chk("story with music",A.post("stories",{"user_id":a_id,"media_url":f"{a_id}/x.jpg","media_type":"image","music":{"title":"m"},"expires_at":(now+datetime.timedelta(hours=24)).isoformat()+"Z"}))
chk("story voice",A.post("stories",{"user_id":a_id,"media_url":f"{a_id}/v.m4a","media_type":"audio","expires_at":(now+datetime.timedelta(hours=24)).isoformat()+"Z"}))
chk("B sees A post (feed embed)",Bu.get("posts",f"select=id,body,profiles!posts_author_id_fkey(username,display_name)&id=eq.{p}"),lambda s,b:s==200 and len(b)==1 and b[0]["profiles"])
chk("B sees A story (embed)",Bu.get("stories",f"select=id,profiles!stories_user_id_fkey(username)&user_id=eq.{a_id}"),lambda s,b:s==200 and len(b)>=1)
chk("B likes post",Bu.post("post_reactions",{"post_id":p,"user_id":b_id,"reaction":"like"}))
chk("B comments",Bu.post("comments",{"post_id":p,"author_id":b_id,"body":"nice"}))
chk("B follows A",Bu.post("follows",{"follower_id":b_id,"followed_id":a_id}))
chk("B saves post",Bu.post("saves",{"user_id":b_id,"post_id":p}))
chk("A reads notifications",A.get("notifications",f"select=*&recipient_id=eq.{a_id}&limit=20"))
chk("B friend request",Bu.rpc("send_friend_request",{"p_to_user":a_id}))
rq=chk("A sees request",A.get("friend_requests",f"select=id,from_user&to_user=eq.{a_id}&status=eq.pending"),lambda s,b:s==200 and len(b)==1)
if rq: chk("A accepts",A.rpc("respond_friend_request",{"p_request_id":rq[0]["id"],"p_status":"accepted"}))
chk("friends row exists",A.get("friends",f"select=user_a,user_b&or=(user_a.eq.{a_id},user_b.eq.{a_id})"),lambda s,b:s==200 and len(b)==1)
chk("DM A->B",A.post("direct_messages",{"sender_id":a_id,"recipient_id":b_id,"body":"hi"}))
chk("B reads DM",Bu.get("direct_messages",f"select=*&recipient_id=eq.{b_id}"),lambda s,b:s==200 and len(b)==1)
sq=chk("create squad",A.rpc("create_squad",{"p_name":"شلة","p_emoji":"🌙","p_theme":"masri","p_max":10}))
if isinstance(sq,str):
    g=chk("squad readable",A.get("squads",f"select=*&id=eq.{sq}"),lambda s,b:s==200 and len(b)==1 and b[0]["invite_code"])
    chk("B joins squad",Bu.rpc("join_squad_by_code",{"p_code":g[0]["invite_code"]}))
    chk("squad members embed",A.get("squad_members",f"select=*,profiles:user_id(display_name)&squad_id=eq.{sq}"),lambda s,b:s==200 and len(b)==2)
    chk("squad message",A.post("group_messages",{"sender_id":a_id,"conversation_id":g[0]["conversation_id"],"body":"hello"}))
cap=chk("capsule create",A.post("memory_capsules",{"owner_id":a_id,"title":"t","body":"b","media_type":"none","audience":"private","open_at":(now-datetime.timedelta(minutes=1)).isoformat()+"Z","remind_before_hours":2}))
if cap: chk("capsule open",A.rpc("open_capsule",{"p_id":cap[0]["id"]}))
chk("morning question",A.get("morning_questions",f"select=*&active_on=eq.{now.strftime('%Y-%m-%d')}"),lambda s,b:s==200 and len(b)==1 and b[0]["question"])
chk("wellbeing upsert",A.post("wellbeing_settings",{"user_id":a_id,"enabled":True,"daily_limit_minutes":90,"updated_at":now.isoformat()+"Z"},"resolution=merge-duplicates,return=representation","?on_conflict=user_id"))
chk("prayer settings upsert",A.post("prayer_settings",{"user_id":a_id,"city":"Cairo","latitude":30.04,"longitude":31.23,"method":"egyptian","enabled":True},"resolution=merge-duplicates,return=representation","?on_conflict=user_id"))
chk("create majlis room",A.post("majlis_rooms",{"host_id":a_id,"title":"مجلس","description":"d","is_live":True,"audio_provider":"jitsi","audio_channel":"x","is_recorded":True}))
chk("search profiles",Bu.get("profiles",f"select=id,username,display_name&or=(username.ilike.a%25,display_name.ilike.a%25)&limit=5"))
chk("profile visit",Bu.post("profile_visits",{"visitor_id":b_id,"profile_id":a_id},"return=minimal"))
chk("medals read",A.get("medals",f"select=medal,week_start,profiles!medals_user_id_fkey(display_name)&limit=3"))
chk("A hides/mutes via post_prefs",Bu.post("post_prefs",{"post_id":p,"user_id":b_id,"kind":"muted"}))
chk("report post",Bu.post("content_reports",{"reporter_id":b_id,"post_id":p,"reason":"spam"}))

ps=chk("public story publish (video)",A.post("public_stories",{"user_id":a_id,"media_url":f"{a_id}/x.mp4","media_type":"video","caption":"hi @x","allow_comments":True}))
psid=ps[0]["id"] if isinstance(ps,list) and ps else None
chk("public story: image rejected",A.post("public_stories",{"user_id":a_id,"media_url":"x.jpg","media_type":"image"}),lambda s,b:s>=400)
chk("public story visible to non-friend B",Bu.get("public_stories",f"id=eq.{psid}&select=id"),lambda s,b:s==200 and len(b)==1)
chk("public story mention",A.post("public_story_mentions",{"story_id":psid,"mentioned_user_id":b_id}))
chk("B reacts to public story",Bu.post("story_reactions",{"story_kind":"public","story_id":psid,"user_id":b_id,"emoji":"❤️"}))
chk("B changes reaction (upsert)",Bu.post("story_reactions",{"story_kind":"public","story_id":psid,"user_id":b_id,"emoji":"😂"},"resolution=merge-duplicates,return=representation","?on_conflict=story_kind,story_id,user_id"))
cm=chk("B comments on public story",Bu.post("story_comments",{"story_kind":"public","story_id":psid,"owner_id":a_id,"user_id":b_id,"body":"حلو"}))
chk("A (owner) deletes B comment",A.patch("story_comments",f"id=eq.{cm[0]['id']}",{"deleted_at":now.isoformat()+"Z"}),lambda s,b:s==200 and len(b)==1)
chk("B reply as DM to story owner",Bu.post("direct_messages",{"sender_id":b_id,"recipient_id":a_id,"body":"ردًا على قصتك: تمام"}))
chk("B report public story",Bu.post("content_reports",{"reporter_id":b_id,"reported_user_id":a_id,"public_story_id":psid,"kind":"public_story","reason":"x"}))
A.patch("public_stories",f"id=eq.{psid}",{"allow_comments":False})
chk("comments blocked when owner disabled",Bu.post("story_comments",{"story_kind":"public","story_id":psid,"owner_id":a_id,"user_id":b_id,"body":"no"}),lambda s,b:s>=400)
chk("B blocked by A -> story hidden",(lambda r:r)(( A.post("blocks",{"blocker_id":a_id,"blocked_id":b_id}), Bu.get("public_stories",f"id=eq.{psid}&select=id"))[1]),lambda s,b:s==200 and len(b)==0)
chk("owner deletes public story",A.patch("public_stories",f"id=eq.{psid}",{"deleted_at":now.isoformat()+"Z"}),lambda s,b:s==200 and len(b)==1)

sql(f"update public.profiles set is_verified=true, verification_tone='sky' where id='{b_id}'")
chk("verified non-owner cannot pick primary red",Bu.rpc("set_my_badge_tone",{"p_tone":"red"}),lambda s,b:s>=400)
chk("verified non-owner can pick soft mint",Bu.rpc("set_my_badge_tone",{"p_tone":"mint"}))

# --- Stream C: views + insights ---
sql(f"delete from blocks where blocker_id='{a_id}' and blocked_id='{b_id}'")
vp=chk("A video post",A.post("posts",{"author_id":a_id,"body":"v","audience":"public","media_type":"video","media_url":f"{a_id}/v.mp4","music":{"dl":"friends"}}))[0]["id"]
chk("B records view",Bu.rpc("record_post_view",{"p_post":vp}),lambda s,b:s in (200,204))
chk("B records view twice",Bu.rpc("record_post_view",{"p_post":vp}),lambda s,b:s in (200,204))
chk("owner insights views=1 reach=1 (author skipped, throttled)",A.rpc("get_post_insights",{"p_post":vp}),lambda s,b:s==200 and b["views"]==1 and b["reach"]==1)
chk("non-owner insights denied",Bu.rpc("get_post_insights",{"p_post":vp}),lambda s,b:s>=400)
chk("owner updates cover (music.vc)",A.patch("posts",f"id=eq.{vp}",{"music":{"dl":"me","vc":f"{a_id}/c.jpg"}}),lambda s,b:s==200 and b[0]["music"]["vc"])
# stream B: council role escalation guard
_r=A.post("majlis_rooms",{"host_id":a_id,"title":"e2e-roles","status":"live","is_live":True})[1][0]["id"]
A.post("majlis_members",{"room_id":_r,"user_id":a_id,"role":"host"})
Bu.post("majlis_members",{"room_id":_r,"user_id":b_id,"role":"speaker"})
chk("member insert cannot self-assign speaker",A.get("majlis_members",f"select=role&room_id=eq.{_r}&user_id=eq.{b_id}"),lambda s,b:b and b[0]["role"]=="listener")
Bu.patch("majlis_members",f"room_id=eq.{_r}&user_id=eq.{b_id}",{"role":"host"})
chk("member cannot self-promote to host",A.get("majlis_members",f"select=role&room_id=eq.{_r}&user_id=eq.{b_id}"),lambda s,b:b[0]["role"]=="listener")
chk("host promotes member to speaker",A.patch("majlis_members",f"room_id=eq.{_r}&user_id=eq.{b_id}",{"role":"speaker"}),lambda s,b:s==200 and len(b)==1)
chk("host kicks member (left_at)",A.patch("majlis_members",f"room_id=eq.{_r}&user_id=eq.{b_id}",{"left_at":now.isoformat()+"Z"}),lambda s,b:s==200 and len(b)==1)
sql(f"delete from public.majlis_rooms where id='{_r}'")

# --- Stream C: username change ---
nu=f"abdo_{random.randint(10000,99999)}"
chk("username_check bad format",A.rpc("username_check",{"p_username":"a b"}),lambda s,b:s==200 and b["ok"] is False)
chk("username_check available",A.rpc("username_check",{"p_username":nu}),lambda s,b:s==200 and b["ok"] is True)
chk("A changes username",A.patch("profiles",f"id=eq.{a_id}",{"username":nu.upper()}),lambda s,b:s==200 and b[0]["username"]==nu)
chk("A second change blocked (14 days)",A.patch("profiles",f"id=eq.{a_id}",{"username":nu+"x"}),lambda s,b:s>=400 and "rate_limited" in str(b))
chk("B cannot take A username",Bu.patch("profiles",f"id=eq.{b_id}",{"username":nu}),lambda s,b:s>=400)
chk("B invalid chars rejected",Bu.patch("profiles",f"id=eq.{b_id}",{"username":"bad name!"}),lambda s,b:s>=400)
# --- Stream C: highlights ---
hl=chk("A creates highlight",A.post("wanas_highlights",{"owner_id":a_id,"title":"سفر"}))[0]["id"]
chk("A adds post to highlight",A.post("wanas_highlight_items",{"highlight_id":hl,"owner_id":a_id,"kind":"post","ref_id":vp,"media_url":f"{a_id}/v.mp4","media_type":"video"}))
chk("B cannot add to A highlight",Bu.post("wanas_highlight_items",{"highlight_id":hl,"owner_id":b_id,"kind":"post","ref_id":vp}),lambda s,b:s>=400)
chk("B reads A highlight",Bu.get("wanas_highlights",f"owner_id=eq.{a_id}&select=id,title"),lambda s,b:s==200 and len(b)==1)
chk("A renames highlight",A.patch("wanas_highlights",f"id=eq.{hl}",{"title":"سفريات"}),lambda s,b:s==200 and b[0]["title"]=="سفريات")
chk("B cannot delete A highlight",Bu.req if False else Bu.patch("wanas_highlights",f"id=eq.{hl}",{"title":"x"}),lambda s,b:s==200 and b==[])
# --- Stream C: on this day ---
sql(f"insert into public.posts(author_id,body,created_at) values ('{a_id}','otd old',((now() at time zone 'Africa/Cairo') - interval '1 year') at time zone 'Africa/Cairo')")
chk("on_this_day returns last year's post",A.rpc("on_this_day",{"p_limit":20}),lambda s,b:s==200 and any(x["body"]=="otd old" and x["years_ago"]==1 for x in b))
chk("turn off on_this_day",A.rpc("set_on_this_day",{"p_enabled":False}),lambda s,b:s in (200,204))
chk("on_this_day empty when off",A.rpc("on_this_day",{"p_limit":20}),lambda s,b:s==200 and len(b)==0)
chk("weekly recap",A.rpc("weekly_recap",{}),lambda s,b:s==200 and b["enabled"] and b["posts"]>=1)
chk("weekly recap off",(A.rpc("set_weekly_recap",{"p_enabled":False}),A.rpc("weekly_recap",{}))[1],lambda s,b:s==200 and b["enabled"] is False)
# stream C: profile-photo post flag + hide-from-profile via patch_post_music
_pp=A.post("posts",{"author_id":a_id,"body":"e2e photo","audience":"public","music":{"profile_change":"avatar"}})[1][0]["id"]
chk("hide profile photo post",A.rpc("patch_post_music",{"p_post":_pp,"p_patch":{"hidden_profile":True}}),lambda s,b:s==200 and b.get("hidden_profile") is True and b.get("profile_change")=="avatar")
chk("unhide profile photo post",A.rpc("patch_post_music",{"p_post":_pp,"p_patch":{"hidden_profile":False}}),lambda s,b:s==200 and b.get("hidden_profile") is False)
chk("other user cannot patch my post music",Bu.rpc("patch_post_music",{"p_post":_pp,"p_patch":{"hidden_profile":True}}),lambda s,b:s>=400)
# --- Stream E: remix approvals (طلب موافقة صاحب الفيديو) ---
vp2=chk("A posts video for remix",A.post("posts",{"author_id":a_id,"body":"remix me","media_type":"video","media_url":f"{a_id}/r.mp4","audience":"public"}))[0]["id"]
chk("B asks to remix A video",Bu.rpc("request_remix",{"p_post":vp2}),lambda s,b:s==200 and b["status"]=="pending")
chk("A sees pending remix request",A.get("remix_requests",f"post_id=eq.{vp2}&status=eq.pending&select=id,requester_id"),lambda s,b:len(b)==1 and b[0]["requester_id"]==b_id)
chk("B reads only own remix requests",Bu.get("remix_requests",f"owner_id=eq.{a_id}&select=id,requester_id"),lambda s,b:all(x["requester_id"]==b_id for x in b))
_req=A.get("remix_requests",f"post_id=eq.{vp2}&select=id")[1][0]["id"]
chk("B cannot approve own request",Bu.rpc("respond_remix",{"p_request":_req,"p_approve":True}),lambda s,b:s==200 and b.get("ok") is False)
chk("A approves remix",A.rpc("respond_remix",{"p_request":_req,"p_approve":True}),lambda s,b:s==200 and b["status"]=="approved")
chk("B sees approved status",Bu.rpc("remix_status",{"p_post":vp2}),lambda s,b:s==200 and b["status"]=="approved")
chk("A cannot request remix on own video",A.rpc("request_remix",{"p_post":vp2}),lambda s,b:s==200 and b["status"]=="self")
chk("A denies remix globally",A.rpc("remix_settings_set",{"p_allow":False,"p_auto":False}),lambda s,b:s==200 and b["allow"] is False)
vp3=A.post("posts",{"author_id":a_id,"body":"no remix","media_type":"video","media_url":f"{a_id}/r2.mp4","audience":"public"})[1][0]["id"]
chk("B blocked when owner disabled",Bu.rpc("request_remix",{"p_post":vp3}),lambda s,b:s==200 and b["status"]=="disabled")
chk("A allows one video only",A.rpc("patch_post_music",{"p_post":vp3,"p_patch":{"rmx":"allow"}}),lambda s,b:s==200 and b.get("rmx")=="allow")
chk("per-video allow overrides global deny",Bu.rpc("request_remix",{"p_post":vp3}),lambda s,b:s==200 and b["status"]=="approved")
A.rpc("remix_settings_set",{"p_allow":True,"p_auto":True})
vp4=A.post("posts",{"author_id":a_id,"body":"auto","media_type":"video","media_url":f"{a_id}/r3.mp4","audience":"public"})[1][0]["id"]
chk("auto-approve grants instantly",Bu.rpc("request_remix",{"p_post":vp4}),lambda s,b:s==200 and b["status"]=="approved" and b.get("auto") is True)
A.rpc("remix_settings_set",{"p_allow":True,"p_auto":False})
chk("owner got remix notification",A.get("notifications","kind=eq.remix_request&select=id,payload"),lambda s,b:len(b)>=1 and b[0]["payload"].get("post"))
chk("requester got decision notification",Bu.get("notifications","kind=eq.remix_approved&select=id"),lambda s,b:len(b)>=1)
chk("A's remix settings read back",A.rpc("remix_settings_get",{}),lambda s,b:s==200 and b["allow"] is True and b["auto_approve"] is False)
sql(f"delete from public.notifications where recipient_id in ('{a_id}','{b_id}') and kind like 'remix%'; delete from public.remix_requests where post_id in ('{vp2}','{vp3}','{vp4}'); delete from public.remix_settings where user_id='{a_id}'")
sql(f"delete from public.majlis_rooms where host_id='{a_id}' and title in ('مجلس','voice-e2e')")
print(f"\n{sum(1 for _,g in res if g)}/{len(res)} passed");print("FAILED:",[n for n,g in res if not g])
sys.exit(0 if all(g for _,g in res) else 1)

