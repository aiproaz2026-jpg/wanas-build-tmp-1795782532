-- W4 الإشراف التلقائي على المحتوى العام (منشورات + لقطات + كليبات). الرسائل الخاصة (DM/شلة) ما بتتفحصش أبدًا.
-- الثقة: high = إخفاء + سلّم الحظر (3 ثم 14 ثم 30 يوم، والرابعة حظر لحد مراجعة بشرية)، medium = إخفاء بس من غير حظر، low = ولا حاجة.
-- idempotent. الإخفاء بيتم بـ deleted_at (كل الشاشات والـRLS بتفلتر عليه) والاسترجاع بس عن طريق mod_decide.
create schema if not exists private;

create table if not exists public.mod_cases (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('post','story','public_story')),
  content_id uuid not null,
  author_id uuid not null,
  source text not null default 'media' check (source in ('media','text')),
  state text not null default 'pending' check (state in ('pending','clean','skipped','hidden','banned','review','restored','upheld')),
  confidence text check (confidence in ('high','medium','low')),
  category text,
  detail text,
  attempts int not null default 0,
  locked_at timestamptz,
  appeal_state text not null default 'none' check (appeal_state in ('none','pending','accepted','rejected')),
  appeal_text text,
  appealed_at timestamptz,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  scanned_at timestamptz,
  unique (kind, content_id, source)
);
create index if not exists mod_cases_pending_idx on public.mod_cases (created_at) where state = 'pending';
create index if not exists mod_cases_author_idx on public.mod_cases (author_id, created_at desc);
create index if not exists mod_cases_queue_idx on public.mod_cases (state, appeal_state, created_at desc);

create table if not exists public.mod_offenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  case_id uuid references public.mod_cases(id) on delete set null,
  source_table text,
  source_id uuid,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists mod_offenses_user_idx on public.mod_offenses (user_id, created_at desc) where revoked_at is null;

alter table public.mod_cases enable row level security;
alter table public.mod_offenses enable row level security;
drop policy if exists mod_cases_read on public.mod_cases;
create policy mod_cases_read on public.mod_cases for select to authenticated
  using (author_id = (select auth.uid()) or private.is_admin((select auth.uid())));
drop policy if exists mod_offenses_read on public.mod_offenses;
create policy mod_offenses_read on public.mod_offenses for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin((select auth.uid())));
revoke insert, update, delete on public.mod_cases, public.mod_offenses from anon, authenticated;
grant select on public.mod_cases, public.mod_offenses to authenticated;

-- الحظر ساري على اللقطات العامة كمان (الباقي متغطّي في 20261127000200)
do $$ begin
  if to_regclass('public.public_stories') is not null then
    drop trigger if exists wanas_block_banned_writes on public.public_stories;
    create trigger wanas_block_banned_writes before insert on public.public_stories
      for each row execute function public.wanas_block_banned_writes();
  end if;
end $$;

-- ===== سلّم الحظر =====
-- r = عدد المخالفات الفعّالة (غير الملغية). 1→3 يوم، 2→14 يوم، 3→30 يوم، 4+→حظر مفتوح لحد مراجعة بشرية.
create or replace function private.mod_ladder_days(r int) returns int language sql immutable as $$
  select case when r <= 0 then 0 when r = 1 then 3 when r = 2 then 14 when r = 3 then 30 else null end;
$$;

-- يعيد حساب الحظر التلقائي من المخالفات الفعّالة (بيلمس بس الحظر اللي سببه يبدأ بـ auto:mod). حظر الأدمن اليدوي ما بيتمسّش.
create or replace function private.mod_recompute_ban(p_user uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare r int; last_at timestamptz; days int; exp timestamptz; manual boolean;
begin
  select count(*), max(created_at) into r, last_at from public.mod_offenses where user_id = p_user and revoked_at is null;
  select exists(select 1 from public.user_bans b where b.user_id = p_user and coalesce(b.reason,'') not like 'auto:mod%') into manual;
  if r = 0 then
    delete from public.user_bans where user_id = p_user and coalesce(reason,'') like 'auto:mod%';
    return null;
  end if;
  if manual then return null; end if;
  days := private.mod_ladder_days(r);
  exp := case when days is null then null else last_at + make_interval(days => days) end;
  if exp is not null and exp <= now() then
    delete from public.user_bans where user_id = p_user and coalesce(reason,'') like 'auto:mod%';
    return null;
  end if;
  insert into public.user_bans(user_id, banned_by, reason, banned_at, expires_at)
    values (p_user, null, case when days is null then 'auto:mod review' else 'auto:mod ' || days || 'd' end, now(), exp)
    on conflict (user_id) do update set reason = excluded.reason, expires_at = excluded.expires_at, banned_at = excluded.banned_at
    where coalesce(public.user_bans.reason,'') like 'auto:mod%';
  return exp;
end $$;
revoke all on function private.mod_recompute_ban(uuid) from public, anon, authenticated;

create or replace function private.mod_notify(p_user uuid, p_title text, p_body text, p_level text, p_case uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications(recipient_id, actor_id, kind, payload)
    values (p_user, null, 'moderation', jsonb_build_object('title', p_title, 'body', p_body, 'level', p_level, 'case_id', p_case));
exception when others then null; -- الإشعار مش لازم يوقّف الإنفاذ
end $$;
revoke all on function private.mod_notify(uuid, text, text, text, uuid) from public, anon, authenticated;

-- يطبّق العقوبة: high = مخالفة + حظر، medium = إخفاء بس. بيرجّع الحالة الجديدة للحالة (case).
create or replace function private.mod_punish(p_user uuid, p_case uuid, p_high boolean, p_table text, p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare r int; days int; ban_until timestamptz; st text; msg text;
begin
  if not p_high then
    perform private.mod_notify(p_user, 'المحتوى اتخبّى', 'المحتوى ده اتخبّى لحد المراجعة. من غير حظر. لو شايفها غلطة قدّم اعتراض.', 'hidden', p_case);
    return 'hidden';
  end if;
  insert into public.mod_offenses(user_id, case_id, source_table, source_id) values (p_user, p_case, p_table, p_id);
  select count(*) into r from public.mod_offenses where user_id = p_user and revoked_at is null;
  days := private.mod_ladder_days(r);
  ban_until := private.mod_recompute_ban(p_user);
  if days is null then
    st := 'review';
    msg := 'حسابك اتوقف لحد ما فريق الإشراف يراجعه. تقدر تقدّم اعتراض.';
  else
    st := 'banned';
    msg := 'اتوقف حسابك ' || days || ' يوم بسبب محتوى مخالف (المرة رقم ' || r || '). تقدر تقدّم اعتراض.';
  end if;
  perform private.mod_notify(p_user, 'اتوقف حسابك مؤقتًا', msg, st, p_case);
  return st;
end $$;
revoke all on function private.mod_punish(uuid, uuid, boolean, text, uuid) from public, anon, authenticated;

create or replace function private.mod_set_hidden(p_kind text, p_id uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v timestamptz := case when p_hidden then now() else null end;
begin
  perform set_config('wanas.mod_skip', '1', true);
  if p_kind = 'post' then update public.posts set deleted_at = v where id = p_id;
  elsif p_kind = 'story' then update public.stories set deleted_at = v where id = p_id;
  elsif p_kind = 'public_story' then update public.public_stories set deleted_at = v where id = p_id;
  end if;
end $$;
revoke all on function private.mod_set_hidden(text, uuid, boolean) from public, anon, authenticated;

-- ===== الطابور: كل محتوى جديد فيه صورة/فيديو بيدخل mod_cases (pending) =====
create or replace function private.mod_media_list(p_kind text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare j jsonb := '[]'::jsonb; r record;
begin
  if p_kind = 'post' then
    select media_url, media_type, media into r from public.posts where id = p_id;
    if r.media is not null and jsonb_typeof(r.media) = 'array' and jsonb_array_length(r.media) > 0 then
      select coalesce(jsonb_agg(jsonb_build_object('url', e->>'url', 'type', case when lower(coalesce(e->>'type','')) like 'video%' then 'video' else 'image' end)), '[]'::jsonb)
        into j from jsonb_array_elements(r.media) e
        where coalesce(e->>'url','') <> '' and lower(coalesce(e->>'type','image')) similar to '(image|photo|video)%';
    elsif coalesce(r.media_url,'') <> '' and lower(coalesce(r.media_type,'')) similar to '(image|photo|video)%' then
      j := jsonb_build_array(jsonb_build_object('url', r.media_url, 'type', case when lower(r.media_type) like 'video%' then 'video' else 'image' end));
    end if;
  elsif p_kind = 'story' then
    select media_url, media_type into r from public.stories where id = p_id;
    if coalesce(r.media_url,'') <> '' and lower(coalesce(r.media_type,'')) similar to '(image|photo|video)%' then
      j := jsonb_build_array(jsonb_build_object('url', r.media_url, 'type', case when lower(r.media_type) like 'video%' then 'video' else 'image' end));
    end if;
  elsif p_kind = 'public_story' then
    select media_url into r from public.public_stories where id = p_id;
    if coalesce(r.media_url,'') <> '' then j := jsonb_build_array(jsonb_build_object('url', r.media_url, 'type', 'video')); end if;
  end if;
  return j;
end $$;
revoke all on function private.mod_media_list(text, uuid) from public, anon, authenticated;

create or replace function private.mod_kick(p_case uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := 'https://jsahypfghttityckdkpu.supabase.co/functions/v1/mod-scan',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'wanas_push_drain_secret')),
    body := jsonb_build_object('case_id', p_case),
    timeout_milliseconds := 5000);
exception when others then null; -- الـcron بيلحقها
end $$;
revoke all on function private.mod_kick(uuid) from public, anon, authenticated;

create or replace function private.mod_enqueue() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text := case tg_table_name when 'posts' then 'post' when 'stories' then 'story' else 'public_story' end;
        who uuid := coalesce(nullif(to_jsonb(new)->>'author_id','')::uuid, nullif(to_jsonb(new)->>'user_id','')::uuid);
        cid uuid;
begin
  if who is null or current_setting('wanas.mod_skip', true) = '1' then return new; end if;
  if jsonb_array_length(private.mod_media_list(k, new.id)) = 0 then return new; end if;
  insert into public.mod_cases(kind, content_id, author_id, source) values (k, new.id, who, 'media')
    on conflict (kind, content_id, source) do update
      set state = 'pending', attempts = 0, locked_at = null
      where public.mod_cases.state in ('clean','skipped','pending') and tg_op = 'UPDATE'
    returning id into cid;
  if cid is not null then perform private.mod_kick(cid); end if;
  return new;
end $$;

do $$ declare t text; begin
  foreach t in array array['posts','stories','public_stories'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists zz_mod_enqueue_ins on public.%I', t);
      execute format('create trigger zz_mod_enqueue_ins after insert on public.%I for each row execute function private.mod_enqueue()', t);
    end if;
  end loop;
  execute 'drop trigger if exists zz_mod_enqueue_upd on public.posts';
  execute 'create trigger zz_mod_enqueue_upd after update of media_url, media on public.posts for each row when (old.media_url is distinct from new.media_url or old.media is distinct from new.media) execute function private.mod_enqueue()';
end $$;

-- ===== للـedge function (service_role بس) =====
create or replace function public.mod_claim_cases(p_limit int default 5, p_case uuid default null) returns table(case_id uuid, kind text, content_id uuid, author_id uuid, media jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with c as (
    select m.id from public.mod_cases m
     where m.source = 'media' and m.state = 'pending' and m.attempts < 5
       and (m.locked_at is null or m.locked_at < now() - interval '3 minutes')
       and (p_case is null or m.id = p_case)
     order by m.created_at limit greatest(1, least(p_limit, 10)) for update skip locked)
  update public.mod_cases m set locked_at = now(), attempts = m.attempts + 1 from c where m.id = c.id
  returning m.id, m.kind, m.content_id, m.author_id, private.mod_media_list(m.kind, m.content_id);
end $$;

create or replace function public.mod_apply_verdict(p_case uuid, p_conf text, p_cat text, p_detail text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare c public.mod_cases; st text;
begin
  select * into c from public.mod_cases where id = p_case for update;
  if not found then raise exception 'no case' using errcode = 'P0002'; end if;
  if c.state <> 'pending' then return c.state; end if;
  if p_conf not in ('high','medium','low') then raise exception 'bad conf' using errcode = '22023'; end if;
  if p_conf = 'low' then
    update public.mod_cases set state = 'clean', confidence = 'low', category = p_cat, detail = left(p_detail, 300), scanned_at = now(), locked_at = null where id = p_case;
    return 'clean';
  end if;
  perform private.mod_set_hidden(c.kind, c.content_id, true);
  st := private.mod_punish(c.author_id, p_case, p_conf = 'high', c.kind, c.content_id);
  update public.mod_cases set state = st, confidence = p_conf, category = p_cat, detail = left(p_detail, 300), scanned_at = now(), locked_at = null where id = p_case;
  return st;
end $$;

create or replace function public.mod_mark_skipped(p_case uuid, p_why text) returns void
language sql security definer set search_path = '' as $$
  update public.mod_cases set state = 'skipped', detail = left(p_why, 300), scanned_at = now(), locked_at = null where id = p_case and state = 'pending';
$$;
-- لو الفحص فشل 5 مرات يتعلّم skipped (المحتوى بيفضل ظاهر، وبيظهر في الكونسول)
create or replace function public.mod_release_case(p_case uuid, p_err text) returns void
language sql security definer set search_path = '' as $$
  update public.mod_cases set locked_at = null, detail = left(p_err, 300),
    state = case when attempts >= 5 then 'skipped' else state end where id = p_case and state = 'pending';
$$;
revoke all on function public.mod_claim_cases(int, uuid), public.mod_apply_verdict(uuid, text, text, text), public.mod_mark_skipped(uuid, text), public.mod_release_case(uuid, text) from public, anon, authenticated;
grant execute on function public.mod_claim_cases(int, uuid), public.mod_apply_verdict(uuid, text, text, text), public.mod_mark_skipped(uuid, text), public.mod_release_case(uuid, text) to service_role;

-- ===== للمستخدم: حالتي + اعتراض =====
create or replace function public.mod_my_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b_until timestamptz; b_on boolean := false; cases jsonb;
begin
  if uid is null then return jsonb_build_object('ban', null, 'cases', '[]'::jsonb); end if;
  select true, b.expires_at into b_on, b_until from public.user_bans b where b.user_id = uid and (b.expires_at is null or b.expires_at > now()) limit 1;
  b_on := coalesce(b_on, false);
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'state', state, 'level', confidence, 'category', category, 'appeal', appeal_state, 'at', created_at) order by created_at desc), '[]'::jsonb)
    into cases from (select * from public.mod_cases where author_id = uid and state in ('hidden','banned','review') order by created_at desc limit 20) x;
  return jsonb_build_object('ban', case when b_on then jsonb_build_object('until', b_until, 'permanent', b_until is null) else null end, 'cases', cases);
end $$;
revoke all on function public.mod_my_status() from public, anon;
grant execute on function public.mod_my_status() to authenticated;

create or replace function public.mod_appeal(p_case uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); c public.mod_cases;
begin
  if uid is null then raise exception 'login' using errcode = '42501'; end if;
  select * into c from public.mod_cases where id = p_case and author_id = uid for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if c.state not in ('hidden','banned','review') then raise exception 'not appealable' using errcode = '22023'; end if;
  if c.appeal_state <> 'none' then raise exception 'already appealed' using errcode = '22023'; end if;
  update public.mod_cases set appeal_state = 'pending', appeal_text = left(btrim(coalesce(p_text, '')), 500), appealed_at = now() where id = p_case;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.mod_appeal(uuid, text) from public, anon;
grant execute on function public.mod_appeal(uuid, text) to authenticated;

-- ===== للأدمن: قرار بشري =====
-- restore: يرجّع المحتوى + يلغي المخالفة + يعيد حساب الحظر. uphold: يثبّت القرار (والاعتراض يترفض). unban: يرفع الحظر التلقائي بس.
create or replace function public.mod_decide(p_case uuid, p_action text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); c public.mod_cases; h private.mod_hits;
begin
  if uid is null or not private.is_admin(uid) then raise exception 'admins only' using errcode = '42501'; end if;
  if p_action not in ('restore','uphold','unban') then raise exception 'bad action' using errcode = '22023'; end if;
  select * into c from public.mod_cases where id = p_case for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if p_action = 'restore' then
    if c.source = 'text' and c.kind = 'post' then
      select * into h from private.mod_hits where table_name = 'posts' and row_id = c.content_id and hidden;
      if found then
        perform set_config('wanas.mod_skip', '1', true);
        update public.posts set body = h.original where id = c.content_id;
        update private.mod_hits set hidden = false, original = null where table_name = 'posts' and row_id = c.content_id;
      end if;
    end if;
    perform private.mod_set_hidden(c.kind, c.content_id, false);
    update public.mod_offenses set revoked_at = now() where case_id = c.id and revoked_at is null;
    perform private.mod_recompute_ban(c.author_id);
    update public.mod_cases set state = 'restored', appeal_state = case when appeal_state = 'pending' then 'accepted' else appeal_state end, decided_by = uid, decided_at = now() where id = c.id;
    perform private.mod_notify(c.author_id, 'رجّعنا المحتوى', 'راجعنا اعتراضك والمحتوى رجع. آسفين على الإزعاج.', 'restored', c.id);
  elsif p_action = 'uphold' then
    update public.mod_cases set appeal_state = case when appeal_state = 'pending' then 'rejected' else appeal_state end, decided_by = uid, decided_at = now() where id = c.id;
    if c.appeal_state = 'pending' then perform private.mod_notify(c.author_id, 'الاعتراض اتراجع', 'راجعنا اعتراضك وقرار الإخفاء فضل زي ما هو.', c.state, c.id); end if;
  else
    update public.mod_offenses set revoked_at = now() where user_id = c.author_id and revoked_at is null;
    delete from public.user_bans where user_id = c.author_id and coalesce(reason,'') like 'auto:mod%';
    update public.mod_cases set decided_by = uid, decided_at = now() where id = c.id;
  end if;
  insert into public.moderation_actions(admin_id, action, target_type, target_id, reason)
    values (uid, case p_action when 'restore' then 'restore_content' when 'unban' then 'unban_user' else 'note' end,
            case when p_action = 'unban' then 'user' when c.kind = 'post' then 'post' else 'story' end,
            case when p_action = 'unban' then c.author_id else c.content_id end,
            left('[mod_case ' || c.id || '] ' || p_action || coalesce(' - ' || p_note, ''), 500));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.mod_decide(uuid, text, text) from public, anon;
grant execute on function public.mod_decide(uuid, text, text) to authenticated;

-- ===== cron: يلحق أي حالة اتأخرت (الـtrigger بيشغّل الفحص فورًا) =====
do $wanas$
declare j bigint;
begin
  select jobid into j from cron.job where jobname = 'wanas-mod-scan' limit 1;
  if j is not null then perform cron.unschedule(j); end if;
  perform cron.schedule('wanas-mod-scan', '* * * * *', $job$
    select net.http_post(
      url := 'https://jsahypfghttityckdkpu.supabase.co/functions/v1/mod-scan',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'wanas_push_drain_secret')),
      body := jsonb_build_object('limit', 5),
      timeout_milliseconds := 10000)
    where exists (select 1 from public.mod_cases where state = 'pending' and attempts < 5);
  $job$);
end $wanas$;

-- معاينة حالة للأدمن (المحتوى المخفي مش ظاهر بالـRLS العادي): الوسائط + نص المنشور الأصلي لو اتخبّى نصيًا
create or replace function public.mod_case_preview(p_case uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.mod_cases; txt text;
begin
  if auth.uid() is null or not private.is_admin(auth.uid()) then raise exception 'admins only' using errcode = '42501'; end if;
  select * into c from public.mod_cases where id = p_case;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if c.kind = 'post' then
    select coalesce(h.original, p.body) into txt from public.posts p left join private.mod_hits h on h.table_name = 'posts' and h.row_id = p.id and h.hidden where p.id = c.content_id;
  end if;
  return jsonb_build_object('media', private.mod_media_list(c.kind, c.content_id), 'text', txt);
end $$;
revoke all on function public.mod_case_preview(uuid) from public, anon;
grant execute on function public.mod_case_preview(uuid) to authenticated;
