#!/usr/bin/env python3
"""Stream C: بيزرع ٦٠ منشور (فيديو + صور + نص) للحساب التجريبي عشان اختبار الـOOM (ملف شخصي وتبويب الفيديو).
python3 scripts/seed_posts_c.py [--count 60]   |   python3 scripts/seed_posts_c.py --clean"""
import os, re, subprocess, sys, tempfile
sys.argv, _argv = sys.argv[:1], sys.argv[1:]
src = open(os.path.join(os.path.dirname(__file__), "api_e2e.py")).read().split("a_id,a_tok=newuser")[0]
exec(src)  # req, sql, U, B, ANON
TAG = "[c-seed]"
qa_id = sql("select id from auth.users where email='wanas.qa@mailinator.com'")[0]["id"]
if "--clean" in _argv:
    sql(f"delete from public.posts where author_id='{qa_id}' and body like '{TAG}%'")
    print("cleaned"); sys.exit(0)
count = int(_argv[_argv.index("--count") + 1]) if "--count" in _argv else 60
s, r = req("POST", B + "/auth/v1/token?grant_type=password", {"email": "wanas.qa@mailinator.com", "password": os.environ.get("WANAS_QA_PASSWORD", "")}, {"apikey": ANON})
Q = U(qa_id, r["access_token"])
d = tempfile.mkdtemp()
subprocess.run(["ffmpeg", "-y", "-f", "lavfi", "-i", "testsrc=size=480x640:rate=15:duration=3", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", f"{d}/v.mp4"], capture_output=True)
subprocess.run(["ffmpeg", "-y", "-f", "lavfi", "-i", "testsrc=size=640x800:rate=1:duration=1", "-frames:v", "1", f"{d}/i.png"], capture_output=True)
def up(name, mime):
    path = f"{qa_id}/cseed-{name}"
    s, b = req("POST", f"{B}/storage/v1/object/chat-media/{path}", None, {**Q.h, "content-type": mime, "x-upsert": "true"}, raw=open(f"{d}/{name}", "rb").read())
    assert s < 300, (s, b)
    return path
vp, ip = up("v.mp4", "video/mp4"), up("i.png", "image/png")
rows = []
for n in range(count):
    k = n % 3
    row = {"media_type": None, "media_url": None, "author_id": qa_id, "body": f"{TAG} منشور اختبار رقم {n} " + ("نص طويل " * (30 if n % 5 == 0 else 2))}
    if k == 0: row.update(media_type="video", media_url=vp)
    elif k == 1: row.update(media_type="image", media_url=ip)
    rows.append(row)
s, b = Q.post("posts", rows)
print("inserted", len(b) if s < 300 else (s, b))
