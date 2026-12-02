"""Local SQL test for the W4 moderation migrations on an embedded Postgres (pgserver), with minimal stubs of the
Supabase pieces (auth, roles, cron, net, vault). Run: python3 tests/mod_sql_harness.py  (needs: pip install pgserver psycopg2-binary)"""
import glob, os, sys, tempfile, pgserver, psycopg2
d = tempfile.mkdtemp(); srv = pgserver.get_server(d)
uri = srv.get_uri()
c = psycopg2.connect(uri); c.autocommit = True; cur = c.cursor()
def run(sql, args=None):
    cur.execute(sql, args)
    try: return cur.fetchall()
    except psycopg2.ProgrammingError: return None
run("""
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema private; create schema cron; create schema net; create schema vault;
create table auth.users(id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true),'')::uuid $$;
create table cron.job(jobid bigserial primary key, jobname text);
create function cron.unschedule(b bigint) returns void language sql as 'select 1';
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job(jobname) values (n) returning jobid $$;
create function net.http_post(url text, headers jsonb default '{}', body jsonb default '{}', timeout_milliseconds int default 1000) returns bigint language sql as 'select 1::bigint';
create table vault.decrypted_secrets(name text, decrypted_secret text);
create table public.profiles(id uuid primary key);
create table public.posts(id uuid primary key default gen_random_uuid(), author_id uuid not null, body text, media_url text, media_type text, media jsonb, deleted_at timestamptz);
create table public.comments(id uuid primary key default gen_random_uuid(), author_id uuid not null, post_id uuid, body text, deleted_at timestamptz);
create table public.majlis_messages(id uuid primary key default gen_random_uuid(), author_id uuid, room_id uuid, body text);
create table public.majlis_reports(id uuid primary key default gen_random_uuid(), reporter_id uuid, room_id uuid, reason text, created_at timestamptz default now());
create table public.content_reports(id uuid primary key default gen_random_uuid(), reporter_id uuid, reported_user_id uuid, post_id uuid, comment_id uuid, kind text, reason text, status text, created_at timestamptz default now());
create table public.notifications(id uuid primary key default gen_random_uuid(), recipient_id uuid, actor_id uuid, kind text, payload jsonb, read_at timestamptz, created_at timestamptz default now());
create table public.stories(id uuid primary key default gen_random_uuid(), user_id uuid not null, media_url text, media_type text, deleted_at timestamptz);
create table public.public_stories(id uuid primary key default gen_random_uuid(), user_id uuid not null, media_url text not null, media_type text default 'video', deleted_at timestamptz);
create table public.direct_messages(id uuid primary key default gen_random_uuid(), sender_id uuid, body text);
create table public.group_messages(id uuid primary key default gen_random_uuid(), sender_id uuid, body text);
create function private.is_moderator() returns boolean language sql as 'select false';
""")
base = "supabase/migrations/"
for f in ["20261127000100_moderation_console.sql","20261127000200_moderation_enforce.sql","20261127001530_auto_moderation.sql","20261203040001_mod_scan_core.sql","20261203040002_mod_words_tuning.sql"]:
    sql = open(base + f).read()
    try: run(sql); print("applied", f)
    except Exception as e: print("FAIL", f, str(e)[:600]); sys.exit(1)
# idempotency: apply mine twice
for f in ["20261203040001_mod_scan_core.sql","20261203040002_mod_words_tuning.sql"]:
    run(open(base + f).read()); print("re-applied", f)
run("grant usage on schema public, private to authenticated, service_role; grant all on all tables in schema public to service_role;")
fails = 0
def ok(name, cond, extra=""):
    global fails
    print(("PASS " if cond else "FAIL ") + name, extra if not cond else "")
    fails += (not cond)
U1 = run("insert into auth.users(email) values ('u1@x') returning id")[0][0]
U2 = run("insert into auth.users(email) values ('u2@x') returning id")[0][0]
ADM = run("insert into auth.users(email) values ('adm@x') returning id")[0][0]
run("insert into public.admins(user_id, role) values (%s,'owner')", (ADM,))
def as_user(u): run("select set_config('request.uid', %s, false)", (str(u),))
def post(u, body=None, media=None):
    return run("insert into public.posts(author_id, body, media_url, media_type) values (%s,%s,%s,%s) returning id", (u, body, media, 'image' if media else None))[0][0]
def verdict(case, conf): return run("select public.mod_apply_verdict(%s,%s,'explicit_sexual','t')", (case, conf))[0][0]
def case_of(pid): return run("select id from public.mod_cases where content_id=%s and source='media'", (pid,))[0][0]
def ban(u): return run("select expires_at, reason from public.user_bans where user_id=%s", (u,))
def hidden(pid): return run("select deleted_at is not null from public.posts where id=%s", (pid,))[0][0]

# enqueue
p = post(U1, "hi", "u1/a.jpg"); c1 = case_of(p)
ok("enqueue on media post", run("select state from public.mod_cases where id=%s", (c1,))[0][0] == 'pending')
ok("no case for text-only post", run("select count(*) from public.mod_cases where content_id=%s", (post(U1, "just text"),))[0][0] == 0)
cl = run("select * from public.mod_claim_cases(5, %s)", (c1,))
ok("claim returns media list", len(cl) == 1 and cl[0][4][0]['url'] == 'u1/a.jpg', str(cl))
ok("second claim empty (locked)", len(run("select * from public.mod_claim_cases(5, %s)", (c1,))) == 0)
# low
ok("low -> clean, visible", verdict(c1, 'low') == 'clean' and not hidden(p))
# medium
p2 = post(U1, None, "u1/b.jpg"); c2 = case_of(p2)
ok("medium -> hidden", verdict(c2, 'medium') == 'hidden' and hidden(p2))
ok("medium no ban", ban(U1) == [])
ok("medium notice", run("select count(*) from public.notifications where recipient_id=%s and kind='moderation' and payload->>'level'='hidden'", (U1,))[0][0] == 1)
# ladder
def high(u, tag):
    pp = post(u, None, f"{u}/{tag}.jpg"); cc = case_of(pp); st = verdict(cc, 'high'); return pp, cc, st
pA, cA, sA = high(U1, 'h1')
b = ban(U1)
ok("1st high -> 3d ban", sA == 'banned' and len(b) == 1 and 2.9 < (b[0][0] - run("select now()")[0][0]).total_seconds()/86400 <= 3.01, str(b))
pB, cB, sB = high(U1, 'h2')
b = ban(U1); ok("2nd high -> 14d", 13.9 < (b[0][0] - run("select now()")[0][0]).total_seconds()/86400 <= 14.01, str(b))
pC, cC, sC = high(U1, 'h3')
b = ban(U1); ok("3rd high -> 30d", 29.9 < (b[0][0] - run("select now()")[0][0]).total_seconds()/86400 <= 30.01, str(b))
pD, cD, sD = high(U1, 'h4')
b = ban(U1); ok("4th high -> review, permanent", sD == 'review' and b[0][0] is None and b[0][1] == 'auto:mod review', str(b))
# banned writes blocked
as_user(U1)
try: post(U1, "x"); ok("banned user cannot post", False)
except Exception as e: ok("banned user cannot post", 'account_banned' in str(e)); 
as_user('00000000-0000-0000-0000-000000000000')
# status RPC (as U1 authenticated)
run("set role authenticated"); as_user(U1)
st = run("select public.mod_my_status()")[0][0]
ok("status shows permanent ban + cases", st['ban'] and st['ban']['permanent'] and len(st['cases']) >= 4, str(st))
# appeal
run("select public.mod_appeal(%s, 'ده غلط')", (cD,))
try: run("select public.mod_appeal(%s, 'again')", (cD,)); ok("double appeal blocked", False)
except Exception as e: ok("double appeal blocked", 'already' in str(e))
as_user(U2)
try: run("select public.mod_appeal(%s, 'x')", (cC,)); ok("other user cannot appeal", False)
except Exception as e: ok("other user cannot appeal", 'not found' in str(e))
try: run("select public.mod_decide(%s,'restore')", (cD,)); ok("non-admin cannot decide", False)
except Exception as e: ok("non-admin cannot decide", 'admins only' in str(e))
ok("other user cannot read cases", run("select count(*) from public.mod_cases")[0][0] == 0)
# admin restore 4th
as_user(ADM)
run("select public.mod_decide(%s,'restore','ok')", (cD,))
run("reset role")
b = ban(U1)
ok("restore 4th -> back to 30d ladder", len(b) == 1 and b[0][0] is not None and 28 < (b[0][0] - run("select now()")[0][0]).total_seconds()/86400 <= 30.01, str(b))
ok("restored content visible", not hidden(pD))
ok("appeal accepted", run("select appeal_state, state from public.mod_cases where id=%s", (cD,))[0] == ('accepted', 'restored'))
run("set role authenticated"); as_user(ADM)
run("select public.mod_decide(%s,'unban')", (cA,)); run("reset role")
ok("unban clears all auto bans", ban(U1) == [])
# manual ban is untouched
run("insert into public.user_bans(user_id, reason) values (%s,'manual')", (U2,))
pp = post(U2, None, "u2/x.jpg") if False else None
run("select private.mod_recompute_ban(%s)", (U2,)); ok("manual ban untouched", len(ban(U2)) == 1)
run("delete from public.user_bans where user_id=%s", (U2,))
# text path
t1 = run("insert into public.posts(author_id, body) values (%s,'يا ابن المتناكه') returning id", (U2,))[0][0]
ok("text sev2 hides post, no ban", run("select body from public.posts where id=%s", (t1,))[0][0].startswith('⚠️') and ban(U2) == [])
tc = run("select id,state,confidence from public.mod_cases where content_id=%s and source='text'", (t1,))
ok("text case created hidden/medium", len(tc) == 1 and tc[0][1] == 'hidden' and tc[0][2] == 'medium', str(tc))
t2 = run("insert into public.posts(author_id, body) values (%s,'هقتلك') returning id", (U2,))[0][0]
ok("text sev3 -> ladder 3d", len(ban(U2)) == 1)
t3 = run("insert into public.posts(author_id, body) values (%s,'ازيك يا حمار') returning id", (U1,))[0][0]
ok("sev1 flag only", run("select body from public.posts where id=%s", (t3,))[0][0] == 'ازيك يا حمار')
ok("clean text untouched", run("insert into public.posts(author_id, body) values (%s,'يوم جميل ودخول موفق') returning body", (U1,))[0][0] == 'يوم جميل ودخول موفق')
run("select set_config('request.uid', %s, false)", (str(ADM),)); run("set role authenticated")
run("select public.mod_decide(%s,'restore','ok')", (tc[0][0],)); run("reset role")
ok("text restore brings body back", run("select body from public.posts where id=%s", (t1,))[0][0] == 'يا ابن المتناكه')

# word list tuning: expected severity (0 = no hit)
def sev(t):
    r = run("select severity from private.mod_scan(%s)", (t,)); return r[0][0] if r else 0
cases = [("كسمك",2),("يا شرموطة",2),("يا ابن المتناكة",2),("هقتلك",3),("روح انتحر",3),("you nigger",3),("fuuuuck you",2),("kosomak",2),("ك س م ك",0),
 ("صباح الخير يا جماعة",0),("دخول الجامعة النهاردة",0),("خولة صاحبتي",0),("الكلب ده لطيف",1),("وسخة الدنيا",1),("زبدة وعسل",0),("هقتل الملل بالقهوة",0),("بقالي كتير مشفتكش",0),("shit happens",1),("class assignment",0),("Scunthorpe",0),("ازاي اقتل نفسي من الضحك",0),("انتحر",0)]
for t, e in cases:
    g = sev(t); ok(f"word '{t}' -> {e}", g == e, f"got {g}")

# DMs never scanned
ok("DM untouched", run("insert into public.direct_messages(sender_id, body) values (%s,'يا ابن المتناكه') returning body", (U1,))[0][0] == 'يا ابن المتناكه')
# stories
s1 = run("insert into public.stories(user_id, media_url, media_type) values (%s,'u/s.jpg','image') returning id", (U1,))[0][0]
cs = run("select id from public.mod_cases where kind='story' and content_id=%s", (s1,))[0][0]
verdict(cs, 'medium'); ok("story hidden", run("select deleted_at is not null from public.stories where id=%s", (s1,))[0][0])
ps = run("insert into public.public_stories(user_id, media_url) values (%s,'u/c.mp4') returning id", (U1,))[0][0]
ok("public story enqueued", run("select count(*) from public.mod_cases where kind='public_story' and content_id=%s", (ps,))[0][0] == 1)
# carousel
pm = run("""insert into public.posts(author_id, media) values (%s, '[{"url":"u/1.jpg","type":"image"},{"url":"u/2.mp4","type":"video"},{"url":"u/f.pdf","type":"file"}]') returning id""", (U1,))[0][0]
ml = run("select private.mod_media_list('post', %s)", (pm,))[0][0]
ok("carousel list = image+video only", len(ml) == 2 and ml[1]['type'] == 'video', str(ml))
print("FAILS:", fails); sys.exit(1 if fails else 0)
