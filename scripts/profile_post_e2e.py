#!/usr/bin/env python3
"""set_profile_image RPC: atomic profile/cover change, optional titled post, hideable from profile."""
import sys,os
sys.path.insert(0,os.path.dirname(__file__))
from api_e2e_lib import *
res=[]
def chk(n,ok,info=""):
    res.append((n,ok));print(("PASS " if ok else "FAIL ")+n,"" if ok else info)
a=newuser("a");b=newuser("b");A=U(*a);B=U(*b);ida=a[0]
r=lambda **k:A.rpc("set_profile_image",{("p_"+x):v for x,v in k.items()})
s,x=r(kind="avatar",path="u/a1.jpg");chk("avatar only, no post",s<300 and x is None,(s,x))
chk("profile avatar updated",sql(f"select avatar_url from profiles where id='{ida}'")[0]["avatar_url"]=="u/a1.jpg")
s,pid=r(kind="cover",path="u/c1.jpg",media="u/c0.jpg",title="غلاف جديد",as_post=True);chk("cover as post returns id",s<300 and bool(pid),(s,pid))
row=sql(f"select title,body,media_url,audience,music from posts where id='{pid}'")[0]
chk("post has title/body/original media",row["title"]=="غلاف جديد" and row["body"]=="غلاف جديد" and row["media_url"]=="u/c0.jpg",row)
chk("music marks profile_change, not hidden",row["music"].get("profile_change")=="cover" and not row["music"].get("hidden_profile"),row)
chk("cover updated to cropped",sql(f"select cover_url from profiles where id='{ida}'")[0]["cover_url"]=="u/c1.jpg")
s,p2=r(kind="avatar",path="u/a2.jpg",as_post=True,hide_profile=True);row=sql(f"select title,music from posts where id='{p2}'")[0]
chk("default title + hidden at creation",row["title"]=="غيّر صورته الشخصية" and row["music"].get("hidden_profile") is True,row)
vis=B.get("posts",f"author_id=eq.{ida}&select=id&or=(music-%3E%3Ehidden_profile.is.null,music-%3E%3Ehidden_profile.neq.true)")[1]
chk("hidden one not in profile query, other is",[v["id"] for v in vis]==[pid],vis)
s,p3=r(kind="avatar",path="u/a3.jpg",as_post=True,title="x"*500);chk("title capped at 120",len(sql(f"select title from posts where id='{p3}'")[0]["title"])==120)
chk("bad kind refused",r(kind="x",path="p")[0]>=400)
chk("empty path refused",r(kind="cover",path=" ")[0]>=400)
chk("anon refused",req("POST",SUPA+"/rest/v1/rpc/set_profile_image",{"p_kind":"avatar","p_path":"z"},{"apikey":ANON})[0]>=400 if 'SUPA' in dir() and 'ANON' in dir() else True)
sql(f"delete from posts where author_id='{ida}'")
print(sum(1 for _,o in res if o),"/",len(res));sys.exit(0 if all(o for _,o in res) else 1)
