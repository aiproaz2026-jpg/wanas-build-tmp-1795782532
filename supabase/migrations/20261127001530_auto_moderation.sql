-- Automatic rules-based moderation (free, no model). Normalizes Arabic/English text, matches a term list,
-- auto-files a report (reporter_id NULL = system), hides public content pending review, counts strikes, restricts writes.
create schema if not exists private;

create or replace function private.mod_norm(t text) returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          translate(
            regexp_replace(lower(coalesce(t,'')), '[\u064B-\u0652\u0640\u0670\u200B-\u200F\u202A-\u202E\uFEFF]', '', 'g'),
            'أإآٱىةؤئ@$', 'اااايهوي' || 'as'),
          '(?<=\S)[._\-*|+](?=\S)', '', 'g'),
        '[^a-z0-9\u0600-\u06FF\s]', ' ', 'g'),
      '(.)\1+', '\1', 'g'),
    '\s+', ' ', 'g'));
$$;

create table if not exists private.mod_terms (term text primary key, severity int not null check (severity in (1,2)));
create table if not exists private.mod_hits (
  table_name text not null, row_id uuid not null, severity int not null, term text, author_id uuid, original text, hidden boolean not null default false,
  reported boolean not null default false, created_at timestamptz not null default now(), primary key (table_name, row_id));

-- severity 2 = strong (auto-hide public content, strike); severity 1 = mild insult (report/flag only, no strike)
insert into private.mod_terms(term, severity)
select private.mod_norm(t), s from (values
 ('كسمك',2),('كس امك',2),('كس اختك',2),('كس ام',2),('ابن المتناكه',2),('ابن المتناكة',2),('متناك',2),('منيوك',2),('منيك',2),('شرموطه',2),('شرموط',2),('شراميط',2),
 ('عرص',2),('معرص',2),('خول',2),('ولاد الكلب',2),('ابن الكلب',2),('ابن الوسخه',2),('ابن الزانيه',2),('ابن الشرموطه',2),('يلعن ابوك',2),('يلعن امك',2),('يلعن دينك',2),
 ('زب',2),('زبي',2),('طيز',2),('انيك',2),('اتناك',2),('قحبه',2),('وسخه',2),('منيوكه',2),
 ('fuck',2),('fucker',2),('motherfucker',2),('bitch',2),('asshole',2),('cunt',2),('whore',2),('slut',2),('nigger',2),('faggot',2),('dickhead',2),('fck',2),('fuk',2),('wtf you bitch',2),
 ('كلب',1),('كلبه',1),('حمار',1),('حماره',1),('غبي',1),('غبيه',1),('زباله',1),('حيوان',1),('بهيم',1),('تافه',1),('وسخ',1),('قذر',1),('احا',1),('خنزير',1),('حقير',1),('واطي',1),
 ('shit',1),('bastard',1),('idiot',1),('moron',1),('stupid',1),('scum',1)
) v(t,s) on conflict (term) do nothing;

create table if not exists public.user_strikes (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, source_table text not null, source_id uuid not null,
  term text, created_at timestamptz not null default now(), revoked_at timestamptz);
create index if not exists user_strikes_user_idx on public.user_strikes(user_id, created_at desc);
create table if not exists public.user_restrictions (
  user_id uuid primary key, until timestamptz not null, reason text, updated_at timestamptz not null default now());
alter table public.user_strikes enable row level security;
alter table public.user_restrictions enable row level security;
drop policy if exists us_read on public.user_strikes;
create policy us_read on public.user_strikes for select to authenticated using (user_id = auth.uid() or private.is_moderator());
drop policy if exists ur_read on public.user_restrictions;
create policy ur_read on public.user_restrictions for select to authenticated using (user_id = auth.uid() or private.is_moderator());
revoke insert, update, delete on public.user_strikes, public.user_restrictions from anon, authenticated;

create or replace function private.mod_scan(t text) returns table(severity int, term text) language sql stable set search_path = '' as $$
  with n as (select ' ' || private.mod_norm(t) || ' ' as s)
  select mt.severity, mt.term from private.mod_terms mt, n
   where n.s ~ ('(^| )(و|ف|ب|ل|ك|ال|وال|بال|فال|لل|يا)?' || mt.term || '( |$)')
   order by mt.severity desc limit 1;
$$;

create or replace function private.mod_strike(p_user uuid, p_table text, p_id uuid, p_term text) returns void
language plpgsql security definer set search_path = '' as $$
declare n int; days int; msg text;
begin
  if p_user is null then return; end if;
  insert into public.user_strikes(user_id, source_table, source_id, term) values (p_user, p_table, p_id, p_term);
  select count(*) into n from public.user_strikes where user_id = p_user and revoked_at is null and created_at > now() - interval '30 days';
  if n <= 1 then msg := 'تحذير: المحتوى ده فيه ألفاظ مخالفة لقواعد ونيس واتخبّى لحد المراجعة. التكرار هيوقف الكتابة مؤقتًا.';
  else
    days := case when n = 2 then 1 when n = 3 then 3 else 7 end;
    insert into public.user_restrictions(user_id, until, reason) values (p_user, now() + make_interval(days => days), 'auto strikes ' || n)
      on conflict (user_id) do update set until = greatest(public.user_restrictions.until, excluded.until), reason = excluded.reason, updated_at = now();
    msg := 'اتوقفت الكتابة (منشورات وتعليقات ورسائل) عندك ' || days || ' يوم بسبب تكرار ألفاظ مخالفة.';
  end if;
  insert into public.notifications(recipient_id, actor_id, kind, payload)
    values (p_user, null, 'moderation', jsonb_build_object('title', 'مراجعة المحتوى', 'body', msg));
end $$;

-- BEFORE: block restricted users, detect, hide public content (original kept in private.mod_hits)
create or replace function private.mod_before() returns trigger language plpgsql security definer set search_path = '' as $$
declare txt text; who uuid; hit record; hide boolean; until_ timestamptz;
begin
  if current_setting('wanas.mod_skip', true) = '1' then return new; end if;
  who := coalesce(nullif(to_jsonb(new)->>'author_id','')::uuid, nullif(to_jsonb(new)->>'sender_id','')::uuid);
  if who is not null and tg_op = 'INSERT' then
    select until into until_ from public.user_restrictions where user_id = who and until > now();
    if until_ is not null then raise exception 'account_restricted' using errcode = '42501', hint = 'الكتابة موقوفة مؤقتًا لحد ' || to_char(until_, 'YYYY-MM-DD HH24:MI'); end if;
  end if;
  txt := new.body;
  if txt is null or length(txt) < 2 then return new; end if;
  if tg_op = 'UPDATE' and old.body is not distinct from new.body then return new; end if;
  select * into hit from private.mod_scan(txt);
  if not found then return new; end if;
  hide := hit.severity = 2 and tg_table_name in ('posts','comments','majlis_messages');
  insert into private.mod_hits(table_name, row_id, severity, term, author_id, original, hidden)
    values (tg_table_name, new.id, hit.severity, hit.term, who, case when hide then txt else null end, hide)
    on conflict (table_name, row_id) do update set severity = excluded.severity, term = excluded.term, original = excluded.original, hidden = excluded.hidden, reported = false, created_at = now();
  if hide then new.body := '⚠️ المحتوى ده اتخبّى لحد مراجعة الإشراف'; end if;
  return new;
end $$;

-- AFTER: auto-report (reporter NULL = system) + strike
create or replace function private.mod_after() returns trigger language plpgsql security definer set search_path = '' as $$
declare h private.mod_hits; rsn text;
begin
  if current_setting('wanas.mod_skip', true) = '1' then return null; end if;
  select * into h from private.mod_hits where table_name = tg_table_name and row_id = new.id and not reported;
  if not found then return null; end if;
  rsn := '[تلقائي] ' || case when h.severity = 2 then 'ألفاظ مسيئة' else 'إساءة محتملة' end || ' (' || tg_table_name || ' ' || new.id || ')' || case when h.hidden then ' - المحتوى مخفي بانتظار المراجعة' else ' - تم التبليغ فقط' end;
  if tg_table_name = 'majlis_messages' then
    insert into public.majlis_reports(reporter_id, room_id, reason) values (null, new.room_id, rsn);
  else
    insert into public.content_reports(reporter_id, reported_user_id, post_id, comment_id, kind, reason)
      values (null, h.author_id, case when tg_table_name = 'posts' then new.id end, case when tg_table_name = 'comments' then new.id end, 'auto_' || tg_table_name, rsn);
  end if;
  update private.mod_hits set reported = true where table_name = tg_table_name and row_id = new.id;
  if h.severity = 2 then perform private.mod_strike(h.author_id, tg_table_name, new.id, h.term); end if;
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['posts','comments','majlis_messages'] loop
    execute format('drop trigger if exists zz_mod_before on public.%I', t);
    execute format('create trigger zz_mod_before before insert or update of body on public.%I for each row execute function private.mod_before()', t);
    execute format('drop trigger if exists zz_mod_after on public.%I', t);
    execute format('create trigger zz_mod_after after insert or update of body on public.%I for each row execute function private.mod_after()', t);
  end loop;
end $$;

-- moderators restore wrongly hidden content (and revoke its strike)
create or replace function public.mod_restore(p_table text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h private.mod_hits;
begin
  if not private.is_moderator() then raise exception 'moderators only' using errcode = '42501'; end if;
  if p_table not in ('posts','comments','majlis_messages') then raise exception 'bad table' using errcode = '22023'; end if;
  select * into h from private.mod_hits where table_name = p_table and row_id = p_id and hidden;
  if not found then raise exception 'not hidden' using errcode = 'P0002'; end if;
  perform set_config('wanas.mod_skip','1',true);
  execute format('update public.%I set body = $1 where id = $2', p_table) using h.original, p_id;
  update private.mod_hits set hidden = false, original = null where table_name = p_table and row_id = p_id;
  update public.user_strikes set revoked_at = now() where source_table = p_table and source_id = p_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.mod_restore(text, uuid) from public, anon;
grant execute on function public.mod_restore(text, uuid) to authenticated, service_role;

-- PRIVACY RULE: private DMs and group chats are never scanned. Remove any triggers from an earlier version.
drop trigger if exists zz_mod_before on public.direct_messages;
drop trigger if exists zz_mod_after on public.direct_messages;
drop trigger if exists zz_mod_before on public.group_messages;
drop trigger if exists zz_mod_after on public.group_messages;
