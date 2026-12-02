// node scripts/ranking_sql_test.mjs supabase/migrations/20261203050000_ranking.sql  (يحتاج @electric-sql/pglite مثبّت خارج المشروع، لا يتغير package.json)
import {PGlite} from '@electric-sql/pglite'; import fs from 'fs';
const db=new PGlite();
await db.exec(`
create schema auth; create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid',true),'')::uuid $$;
create role anon; create role authenticated;
create table profiles(id uuid primary key, created_at timestamptz default now()-interval '30 days', is_verified bool, interests jsonb);
create table posts(id uuid primary key default gen_random_uuid(), author_id uuid, body text, media_type text, category text, created_at timestamptz default now(), likes_count int default 0, comments_count int default 0, views_count int default 0, deleted_at timestamptz, archived_at timestamptz, expires_at timestamptz);
create table follows(follower_id uuid, followed_id uuid, status text);
create table post_reactions(post_id uuid,user_id uuid,reaction text);
create table comments(post_id uuid, author_id uuid, created_at timestamptz default now());
create table saves(post_id uuid,user_id uuid);
create table post_prefs(user_id uuid,post_id uuid,kind text);
create table post_views(post_id uuid, viewer_id uuid, views int, last_at timestamptz default now());
create table blocks(blocker_id uuid, blocked_id uuid);
create table follow_requests(requester_id uuid, target_id uuid);
`);
let sql=fs.readFileSync(process.argv[2],'utf8');
await db.exec(sql); await db.exec(sql); // idempotent
const U=i=>`00000000-0000-0000-0000-00000000000${i}`;
await db.exec(`insert into profiles(id,interests,created_at) values ('${U(1)}','["طبخ"]',now()-interval '60 days'),('${U(2)}','[]',now()-interval '60 days'),('${U(3)}','["طبخ"]',now()-interval '60 days'),('${U(4)}','[]',now()-interval '1 hour'),('${U(5)}','[]',now()-interval '60 days')`);
// u2 spammer: 8 posts same hour same body; u3 normal popular; u4 new account zero engagement; u5 followed by me, old
let ins=[];
for(let k=0;k<8;k++) ins.push(`('${U(2)}','اشتري دلوقتي عرض خاص جدا','image',null,now()-interval '2 hours',1,0,0)`);
ins.push(`('${U(3)}','وصفة طبخ حلوة','video','cooking',now()-interval '5 hours',30,10,200)`);
ins.push(`('${U(4)}','أول بوست ليا هنا','image',null,now()-interval '1 hour',0,0,0)`);
ins.push(`('${U(5)}','صباح الخير يا شلة','image',null,now()-interval '3 hours',2,1,20)`);
ins.push(`('${U(5)}','بوست قديم جدا','image',null,now()-interval '20 days',500,100,5000)`);
await db.exec(`insert into posts(author_id,body,media_type,category,created_at,likes_count,comments_count,views_count) values ${ins.join(',')}`);
await db.exec(`insert into follows values ('${U(1)}','${U(5)}',null),('${U(5)}','${U(1)}',null),('${U(1)}','${U(3)}','pending')`);
await db.exec(`set app.uid='${U(1)}'`);
const show=async(q)=>{const r=await db.query(`select p.body,p.author_id,round(r.score::numeric,3) s,r.reason from (${q}) r join posts p on p.id=r.post_id`); console.table(r.rows.map(x=>({b:x.body.slice(0,14),a:x.author_id.slice(-1),s:x.s,r:x.reason})));return r.rows;};
const feed=await show(`select * from rank_posts('feed',30,0)`);
const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m); if(!c) process.exitCode=1;};
ok(feed.length==11,'old (20d) post excluded from feed: '+feed.length);
ok(feed[0].author_id.endsWith('5')||feed[0].author_id.endsWith('3'),'top is followed/popular');
ok(feed.filter(x=>x.author_id.endsWith('2')).length==8 && +feed.find(x=>x.author_id.endsWith('2')).s < 0.05*+feed[0].s,'spam not in top 3');
const spamMax=Math.max(...feed.filter(x=>x.author_id.endsWith('2')).map(x=>+x.s)); const spamMin=Math.min(...feed.filter(x=>x.author_id.endsWith('2')).map(x=>+x.s));
ok(spamMax>spamMin*1.5,'diversity decay within author');
const clips=await show(`select * from rank_posts('clips',30,0)`); ok(clips.length==1,'clips only video');
const cat=await show(`select * from rank_posts('clips',30,0,'funny')`); ok(cat.length==0,'category filter');
const ex=await show(`select * from rank_posts('explore',30,0)`); ok(ex.length==12 && ex[0].reason=='interest','explore ok '+ex.length);
const pg=await db.query(`select count(*) from rank_posts('feed',3,3)`); ok(pg.rows[0].count==3,'pagination');
// not interested hides
const pid=(await db.query(`select id from posts where body like 'وصفة%'`)).rows[0].id;
await db.exec(`insert into post_prefs values ('${U(1)}','${pid}','not_interested')`);
ok((await db.query(`select count(*) from rank_posts('feed',30,0) where post_id='${pid}'`)).rows[0].count==0,'not_interested hidden');
await db.exec(`delete from post_prefs`);
// seen demotion
const base=+(await db.query(`select score from rank_posts('feed',30,0,null,0) r join posts p on p.id=r.post_id where p.body like 'صباح%'`)).rows[0].score;
const pid2=(await db.query(`select id from posts where body like 'صباح%'`)).rows[0].id;
await db.exec(`insert into post_views values ('${pid2}','${U(1)}',1)`);
const after=+(await db.query(`select score from rank_posts('feed',30,0,null,0) r join posts p on p.id=r.post_id where p.body like 'صباح%'`)).rows[0].score;
ok(after<base,'seen demoted '+base+' -> '+after);
// anonymous
await db.exec(`set app.uid=''`); ok((await db.query(`select count(*) from rank_posts('feed',30,0)`)).rows[0].count>0,'anon works');
await db.exec(`set app.uid='${U(1)}'`);
const pe=await db.query(`select person_id,round(score::numeric,2) s,reason from rank_people(8)`); console.table(pe.rows);
ok(!pe.rows.some(r=>[U(1),U(5),U(3)].includes(r.person_id)),'people exclude me, followed, pending');
await db.exec(`delete from follows where status='pending'`);
ok((await db.query(`select person_id from rank_people(8)`)).rows[0].person_id==U(3),'shared interest first');
await db.exec(`insert into blocks values ('${U(1)}','${U(3)}')`);
ok(!(await db.query(`select * from rank_people(8)`)).rows.some(r=>r.person_id==U(3)),'blocked excluded');
