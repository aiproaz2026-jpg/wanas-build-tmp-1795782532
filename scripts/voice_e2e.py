#!/usr/bin/env python3
"""Voice-room test with 2 participants (host A + listener B) in two headless Chrome tabs with fake mics.
Covers: join, roles from DB, listener cannot publish, raise hand, host promote -> B can talk, mute, demote, kick."""
import json,os,re,sys,time,base64,subprocess,threading,http.server,socketserver,datetime
D=os.path.dirname(os.path.abspath(__file__))
src=open(os.path.join(D,'api_e2e.py')).read().split("res=[]")[0]
exec(src)
res=[]
def chk(name,ok,info=""):
    res.append((name,bool(ok)));print(("PASS " if ok else "FAIL ")+name,"" if ok else str(info)[:300],flush=True)
FN=B+"/functions/v1/voice-token"
def fn(user,body):
    return req("POST",FN,body,{"apikey":ANON,"authorization":"Bearer "+user.tok})
a_id,a_tok=newuser("va");b_id,b_tok=newuser("vb");A=U(a_id,a_tok);Bu=U(b_id,b_tok)
s,r=A.post("majlis_rooms",{"host_id":a_id,"title":"voice-e2e","status":"live","is_live":True}); 
chk("create council room",s<300 and r,(s,r)); rid=r[0]["id"]
A.post("majlis_members",{"room_id":rid,"user_id":a_id,"role":"host"})
chk("B joins as listener",Bu.post("majlis_members",{"room_id":rid,"user_id":b_id,"role":"listener"})[0]<300)
s,ta=fn(A,{"kind":"council","id":rid}); s2,tb=fn(Bu,{"kind":"council","id":rid})
chk("token A host",s==200 and ta.get("role")=="host",(s,ta)); chk("token B listener",s2==200 and tb.get("role")=="listener",(s2,tb))
def claims(t): p=t.split(".")[1]; return json.loads(base64.urlsafe_b64decode(p+"="*(-len(p)%4)))
chk("host canPublish, listener cannot",claims(ta["token"])["video"]["canPublish"] and not claims(tb["token"])["video"]["canPublish"])
# outsider cannot admin
chk("listener cannot admin (403)",fn(Bu,{"kind":"council","id":rid,"action":"kick","target":a_id})[0]==403)
# build pages
os.makedirs("/tmp/vt",exist_ok=True)
for n,t,role in (("a",ta,"host"),("b",tb,"listener")):
    json.dump({"url":t["url"],"token":t["token"],"name":"User"+n.upper(),"role":role},open(f"/tmp/vt/{n}.json","w"))
    subprocess.run(["npx","tsx","scripts/voice/build_html.ts",f"/tmp/vt/{n}.json",f"/tmp/vt/{n}.html"],check=True,cwd=os.path.join(D,".."))
os.chdir("/tmp/vt")
socketserver.TCPServer.allow_reuse_address=True
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a):pass
srv=socketserver.TCPServer(("127.0.0.1",0),Q); threading.Thread(target=srv.serve_forever,daemon=True).start()
def drv(port,n): 
    p=subprocess.Popen(["node",os.path.join(D,"voice/page_driver.mjs"),str(port),f"http://127.0.0.1:{srv.server_address[1]}/{n}.html",n],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,cwd=os.path.join(D,".."))
    assert p.stdout.readline().strip()=="READY"; return p
def ev(p,js):
    p.stdin.write(js.replace("\n"," ")+"\n");p.stdin.flush();l=p.stdout.readline();v=l[4:].strip();return None if v in ("undefined","") else json.loads(v)
pa=drv(9331,"a");pb=drv(9332,"b")
def wait(p,js,t=25):
    end=time.time()+t;v=None
    while time.time()<end:
        v=ev(p,js)
        if v: return v
        time.sleep(1)
    return v
try:
    ok=wait(pa,"window.room&&room.state==='connected'")
    chk("A connected to LiveKit",ok)
    ok=wait(pb,"window.room&&room.state==='connected'")
    chk("B connected to LiveKit",ok)
    chk("A sees 2 participants",wait(pa,"room.remoteParticipants.size===1"))
    chk("B sees 2 participants",wait(pb,"room.remoteParticipants.size===1"))
    chk("A mic published (fake device)",wait(pa,"room.localParticipant.isMicrophoneEnabled"))
    chk("B (listener) mic NOT published",ev(pb,"!room.localParticipant.isMicrophoneEnabled && document.getElementById('mic').disabled"))
    chk("B receives A audio track",wait(pb,"Array.from(room.remoteParticipants.values())[0].audioTrackPublications.size>0 && Array.from(room.remoteParticipants.values())[0].isMicrophoneEnabled"))
    chk("B sees A role label host",ev(pb,"document.getElementById('grid').innerText.includes('المضيف')"))
    ev(pb,"document.getElementById('hand').click(),1")
    chk("A sees B raised hand",wait(pa,"document.querySelector('.hand')!==null"))
    # promote
    print("promote:",fn(A,{"kind":"council","id":rid,"action":"promote","target":b_id}))
    chk("B role -> speaker in DB",A.get("majlis_members",f"select=role&room_id=eq.{rid}&user_id=eq.{b_id}")[1][0]["role"]=="speaker")
    chk("B gets publish permission live",wait(pb,"room.localParticipant.permissions&&room.localParticipant.permissions.canPublish"))
    ev(pb,"document.getElementById('mic').click(),1")
    chk("B can unmute after promote",wait(pb,"room.localParticipant.isMicrophoneEnabled",20))
    chk("A hears B (track published)",wait(pa,"Array.from(room.remoteParticipants.values())[0].isMicrophoneEnabled"))
    # mute by admin
    print("mute:",fn(A,{"kind":"council","id":rid,"action":"mute","target":b_id}))
    chk("host mutes B remotely",wait(pb,"!room.localParticipant.isMicrophoneEnabled",20))
    # demote
    print("demote:",fn(A,{"kind":"council","id":rid,"action":"demote","target":b_id}))
    chk("B role -> listener in DB",A.get("majlis_members",f"select=role&room_id=eq.{rid}&user_id=eq.{b_id}")[1][0]["role"]=="listener")
    chk("B loses publish permission live",wait(pb,"room.localParticipant.permissions&&!room.localParticipant.permissions.canPublish"))
    # kick
    print("kick:",fn(A,{"kind":"council","id":rid,"action":"kick","target":b_id}))
    chk("B kicked (disconnected)",wait(pb,"room.state==='disconnected'",20))
    chk("kicked B cannot re-join (token denied)",fn(Bu,{"kind":"council","id":rid})[0]==403)
    c_id,c_tok=newuser("vc");Cu=U(c_id,c_tok)
    chk("non-member cannot get call token",fn(Cu,{"kind":"call","id":f"{a_id}-{b_id}"})[0]==403)
    chk("participant gets call token",fn(A,{"kind":"call","id":"-".join(sorted([a_id,b_id]))})[0]==200)
    chk("non-member cannot get squad token",fn(Cu,{"kind":"squad","id":"00000000-0000-0000-0000-000000000000"})[0]==403)
    chk("kicked B marked left in DB",A.get("majlis_members",f"select=left_at&room_id=eq.{rid}&user_id=eq.{b_id}")[1][0]["left_at"] is not None)
finally:
    for p in (pa,pb):
        try:p.stdin.write("QUIT\n");p.stdin.flush()
        except:pass
    sql(f"delete from public.majlis_rooms where id='{rid}'")
    print(f"\n{sum(1 for _,g in res if g)}/{len(res)} passed");print("FAILED:",[n for n,g in res if not g])
sys.exit(0 if all(g for _,g in res) else 1)
