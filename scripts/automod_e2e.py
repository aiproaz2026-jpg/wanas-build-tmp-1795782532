#!/usr/bin/env python3
"""Auto-moderation e2e: rules scan, hide, auto-report, strikes, restriction, restore, false-positive sanity."""
import sys,os
sys.path.insert(0,os.path.dirname(__file__))
from api_e2e_lib import *
res=[]
def chk(n,ok,info=""):
    res.append((n,ok));print(("PASS " if ok else "FAIL ")+n,"" if ok else info)
uid,tok=newuser("am");u=U(uid,tok)
aid,atok=newuser("amadm")
def scan(t):
    r=sql("select severity from private.mod_scan($q$"+t+"$q$)");return r[0]["severity"] if r else 0
chk("clean arabic passes",scan("صباح الخير يا جماعة النهارده جميل")==0)
chk("clean english passes",scan("have a nice day, great class assignment")==0)
chk("strong arabic caught",scan("انت يا ابن الكلب")==2)
chk("tashkeel/tatweel/dots evaded",scan("يا ابـــن الكُلْب")==2 and scan("ش.ر.م.و.ط.ه")==2)
chk("repeated letters",scan("عررررص")==2 and scan("fuuuuck you")==2)
chk("mild caught as 1",scan("انت غبي")==1)
chk("prefix variant",scan("والكلب ده")>=1)
chk("word inside word not matched",scan("زبيب وكلمات عاديه جدا")==0 and scan("Scunthorpe classic assistant")==0)
s,r=u.post("posts",{"author_id":uid,"user_id":uid,"body":"يا ابن الكلب والله","audience":"public"});pid=r[0]["id"] if s<300 else None
chk("insulting post accepted but hidden",s<300 and "اتخبّى" in r[0]["body"],str(r)[:150])
rep=sql(f"select reporter_id,kind,reported_user_id from public.content_reports where post_id='{pid}'")
chk("auto report filed, reporter NULL",len(rep)==1 and rep[0]["reporter_id"] is None and rep[0]["reported_user_id"]==uid,str(rep))
chk("strike counted",sql(f"select count(*) n from public.user_strikes where user_id='{uid}'")[0]["n"]==1)
chk("warning notification sent",sql(f"select count(*) n from public.notifications where recipient_id='{uid}' and kind='moderation'")[0]["n"]==1)
s,r=u.post("posts",{"author_id":uid,"user_id":uid,"body":"منشور عادي جدا","audience":"public"});okp=r[0]["id"] if s<300 else None
chk("clean post untouched",s<300 and r[0]["body"]=="منشور عادي جدا")
s,r=u.post("comments",{"author_id":uid,"post_id":okp,"body":"you are a bitch"});cid=r[0]["id"] if s<300 else None
chk("english insult comment hidden + reported",s<300 and "اتخبّى" in r[0]["body"] and sql(f"select count(*) n from public.content_reports where comment_id='{cid}'")[0]["n"]==1,str(r)[:120])
chk("second strike restricts user",sql(f"select count(*) n from public.user_restrictions where user_id='{uid}' and until>now()")[0]["n"]==1)
s,r=u.post("posts",{"author_id":uid,"user_id":uid,"body":"محاولة بعد التقييد","audience":"public"})
chk("restricted user cannot post",s>=400,str(r)[:100])
s,r=u.post("comments",{"author_id":uid,"post_id":okp,"body":"تعليق"})
chk("restricted user cannot comment",s>=400)
# mild: flag only, no strike, content intact
sql(f"delete from public.user_restrictions where user_id='{uid}'")
s,r=u.post("comments",{"author_id":uid,"post_id":okp,"body":"انت غبي والله"});mid=r[0]["id"] if s<300 else None
chk("mild insult: content kept, report filed, no new strike",s<300 and r[0]["body"]=="انت غبي والله" and sql(f"select count(*) n from public.content_reports where comment_id='{mid}'")[0]["n"]==1 and sql(f"select count(*) n from public.user_strikes where user_id='{uid}'")[0]["n"]==2)
# restore requires moderator
s,_=u.rpc("mod_restore",{"p_table":"posts","p_id":pid});chk("normal user cannot restore",s>=400)
A=U(aid,atok)
sql(f"insert into public.admins(user_id) values ('{aid}') on conflict do nothing")
sql(f"delete from public.user_restrictions where user_id='{uid}'")
s,r=A.rpc("mod_restore",{"p_table":"posts","p_id":pid});chk("moderator restores hidden post",s<300,str(r)[:100])
chk("post body restored",sql(f"select body from public.posts where id='{pid}'")[0]["body"]=="يا ابن الكلب والله")
chk("strike revoked on restore",sql(f"select count(*) n from public.user_strikes where source_id='{pid}' and revoked_at is not null")[0]["n"]==1)
chk("restore did not re-hide or re-report",sql(f"select count(*) n from public.content_reports where post_id='{pid}'")[0]["n"]==1)
chk("second restore refused",A.rpc("mod_restore",{"p_table":"posts","p_id":pid})[0]>=400)
s,r=A.rpc("mod_restore",{"p_table":"comments","p_id":cid});chk("moderator restores hidden comment",s<300,str(r)[:100])
sql(f"delete from public.admins where user_id='{aid}'")
sql(f"delete from public.content_reports where reported_user_id='{uid}'; delete from public.comments where author_id='{uid}'; delete from public.posts where author_id='{uid}'; delete from private.mod_hits where author_id='{uid}'; delete from public.user_strikes where user_id='{uid}'; delete from public.user_restrictions where user_id='{uid}'")
bad=[n for n,o in res if not o];print(f"{len(res)-len(bad)}/{len(res)} passed");print("FAILED:",bad);sys.exit(1 if bad else 0)
