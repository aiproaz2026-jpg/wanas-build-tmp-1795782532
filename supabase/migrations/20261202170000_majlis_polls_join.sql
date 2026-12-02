-- استطلاعات المجالس + قواعد مثبتة + موافقة الانضمام (1.0.21)
-- كل الحاجات دي كانت مفاتيح في إعدادات المجلس ومفيش لها أي تنفيذ في السيرفر.

-- ============ استطلاعات الرأي ============
create table if not exists public.majlis_polls (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.majlis_rooms(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  question text not null check (char_length(question) between 2 and 300),
  options jsonb not null,
  allow_multi boolean not null default false,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists majlis_polls_room_idx on public.majlis_polls(room_id, created_at);

create table if not exists public.majlis_poll_votes (
  poll_id uuid not null references public.majlis_polls(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  option_idx integer not null check (option_idx >= 0 and option_idx < 20),
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id, option_idx)
);
create index if not exists majlis_poll_votes_poll_idx on public.majlis_poll_votes(poll_id);

-- ============ طلبات الانضمام ============
create table if not exists public.majlis_join_requests (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.majlis_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  unique (room_id, user_id)
);
create index if not exists majlis_join_requests_room_idx on public.majlis_join_requests(room_id, status);

alter table public.majlis_polls enable row level security;
alter table public.majlis_poll_votes enable row level security;
alter table public.majlis_join_requests enable row level security;

-- قراءة الاستطلاعات: أعضاء الغرفة أو غرفة عامة (مش خاص)
drop policy if exists majlis_polls_select on public.majlis_polls;
create policy majlis_polls_select on public.majlis_polls for select to authenticated using (
  exists (select 1 from public.majlis_members m where m.room_id = majlis_polls.room_id and m.user_id = auth.uid() and m.left_at is null)
  or exists (select 1 from public.majlis_rooms r where r.id = majlis_polls.room_id and coalesce(r.visibility,'public') <> 'private')
);

drop policy if exists majlis_poll_votes_select on public.majlis_poll_votes;
create policy majlis_poll_votes_select on public.majlis_poll_votes for select to authenticated using (
  exists (select 1 from public.majlis_polls p join public.majlis_members m on m.room_id = p.room_id
          where p.id = majlis_poll_votes.poll_id and m.user_id = auth.uid() and m.left_at is null)
  or exists (select 1 from public.majlis_polls p join public.majlis_rooms r on r.id = p.room_id
          where p.id = majlis_poll_votes.poll_id and coalesce(r.visibility,'public') <> 'private')
);

-- طلبات الانضمام: المضيف/المشرف بس، والعضو يشوف طلبه هو
drop policy if exists majlis_join_requests_select on public.majlis_join_requests;
create policy majlis_join_requests_select on public.majlis_join_requests for select to authenticated using (
  user_id = auth.uid()
  or exists (select 1 from public.majlis_rooms r where r.id = majlis_join_requests.room_id and r.host_id = auth.uid())
  or coalesce(private.m_role(majlis_join_requests.room_id, auth.uid()), '') = 'moderator'
);

-- الكتابة كلها عبر الدوال دي (security definer) — مفيش insert/update policies.

-- ============ helpers ============
create or replace function private.majlis_pref_bool(p_host uuid, p_room uuid, p_key text, p_def boolean)
returns boolean language plpgsql stable security definer set search_path to '' as $$
declare cfg jsonb; v text;
begin
  select settings into cfg from public.majlis_rooms where id = p_room;
  v := cfg->>p_key;
  if v is not null then return v::boolean; end if;
  return coalesce(private.pref_text(p_host, 'majlis', p_key, case when p_def then 'true' else 'false' end)::boolean, p_def);
end $$;

-- ============ استطلاعات: إنشاء / تصويت / قفل / قراءة ============
create or replace function public.majlis_poll_create(p_room uuid, p_question text, p_options jsonb, p_multi boolean default false)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := auth.uid(); r public.majlis_rooms; q text := btrim(coalesce(p_question,'')); o jsonb; i int; pid uuid;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  select * into r from public.majlis_rooms where id = p_room;
  if not found then raise exception 'room not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.majlis_members m where m.room_id = p_room and m.user_id = me and m.left_at is null) and r.host_id <> me then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if char_length(q) < 2 then raise exception 'question too short' using errcode = '22023'; end if;
  if jsonb_typeof(p_options) <> 'array' then raise exception 'bad options' using errcode = '22023'; end if;
  o := (select jsonb_agg(btrim(x)) from jsonb_array_elements_text(p_options) x where btrim(x) <> '');
  if o is null or jsonb_array_length(o) < 2 or jsonb_array_length(o) > 6 then raise exception 'options 2..6' using errcode = '22023'; end if;
  if not private.majlis_pref_bool(r.host_id, p_room, 'allowPolls', true) and r.host_id <> me then
    raise exception 'polls off' using errcode = '42501', hint = 'صاحب المجلس قافل الاستطلاعات';
  end if;
  -- whoCanPost: النشر في المجلس (بيمسك الاستطلاعات كمان)
  if r.host_id <> me then
    declare v text := coalesce(private.pref_text(r.host_id, 'majlis', 'whoCanPost', 'all'), 'all');
    begin
      if v = 'owner' then raise exception 'post_owner_only' using errcode = '42501', hint = 'صاحب المجلس مقفل النشر عليه هو بس'; end if;
      if v = 'mods' and coalesce(private.m_role(p_room, me), '') not in ('host','moderator') then
        raise exception 'post_mods_only' using errcode = '42501', hint = 'النشر في المجلس للمشرفين بس';
      end if;
    end;
  end if;
  insert into public.majlis_polls(room_id, author_id, question, options, allow_multi)
    values (p_room, me, q, o, coalesce(p_multi, false)) returning id into pid;
  return jsonb_build_object('ok', true, 'id', pid);
end $$;

create or replace function public.majlis_poll_vote(p_poll uuid, p_idx integer)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := auth.uid(); p public.majlis_polls; had boolean;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  select * into p from public.majlis_polls where id = p_poll;
  if not found then raise exception 'poll not found' using errcode = 'P0002'; end if;
  if p.closed_at is not null then raise exception 'poll closed' using errcode = '42501', hint = 'التصويت في الاستطلاع ده اتقفل'; end if;
  if p_idx < 0 or p_idx >= jsonb_array_length(p.options) then raise exception 'bad option' using errcode = '22023'; end if;
  if not exists (select 1 from public.majlis_members m where m.room_id = p.room_id and m.user_id = me and m.left_at is null)
     and not exists (select 1 from public.majlis_rooms r where r.id = p.room_id and r.host_id = me) then
    raise exception 'not a member' using errcode = '42501';
  end if;
  had := exists (select 1 from public.majlis_poll_votes where poll_id = p_poll and user_id = me and option_idx = p_idx);
  if had then
    delete from public.majlis_poll_votes where poll_id = p_poll and user_id = me and option_idx = p_idx;
  else
    if not p.allow_multi then
      delete from public.majlis_poll_votes where poll_id = p_poll and user_id = me;
    end if;
    insert into public.majlis_poll_votes(poll_id, user_id, option_idx) values (p_poll, me, p_idx)
      on conflict do nothing;
  end if;
  return jsonb_build_object('ok', true, 'voted', not had);
end $$;

create or replace function public.majlis_poll_close(p_poll uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := auth.uid(); p public.majlis_polls; host uuid;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  select * into p from public.majlis_polls where id = p_poll;
  if not found then raise exception 'poll not found' using errcode = 'P0002'; end if;
  select host_id into host from public.majlis_rooms where id = p.room_id;
  if me <> p.author_id and me <> host and coalesce(private.m_role(p.room_id, me), '') <> 'moderator' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.majlis_polls set closed_at = coalesce(closed_at, now()) where id = p_poll;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.majlis_polls_list(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare me uuid := auth.uid(); out jsonb;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  if not exists (select 1 from public.majlis_members m where m.room_id = p_room and m.user_id = me and m.left_at is null)
     and not exists (select 1 from public.majlis_rooms r where r.id = p_room and coalesce(r.visibility,'public') <> 'private')
     and not exists (select 1 from public.majlis_rooms r where r.id = p_room and r.host_id = me) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(x order by x->>'created_at'), '[]'::jsonb) into out from (
    select jsonb_build_object(
      'id', p.id, 'question', p.question, 'options', p.options, 'allow_multi', p.allow_multi,
      'closed_at', p.closed_at, 'author_id', p.author_id, 'created_at', p.created_at,
      'voters', (select count(distinct v.user_id) from public.majlis_poll_votes v where v.poll_id = p.id),
      'counts', coalesce((select jsonb_agg(t.cnt order by t.idx) from (
          select g.idx, count(v.user_id)::int as cnt
          from generate_series(0, jsonb_array_length(p.options) - 1) as g(idx)
          left join public.majlis_poll_votes v on v.poll_id = p.id and v.option_idx = g.idx
          group by g.idx) t), '[]'::jsonb),
      'mine', coalesce((select jsonb_agg(v.option_idx order by v.option_idx) from public.majlis_poll_votes v where v.poll_id = p.id and v.user_id = me), '[]'::jsonb)
    ) as x
    from public.majlis_polls p where p.room_id = p_room order by p.created_at desc limit 20
  ) s;
  return out;
end $$;

-- ============ الانضمام بموافقة ============
create or replace function public.majlis_join_requests_list(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare me uuid := auth.uid(); host uuid; out jsonb;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  select host_id into host from public.majlis_rooms where id = p_room;
  if me <> host and coalesce(private.m_role(p_room, me), '') <> 'moderator' then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', j.user_id, 'status', j.status, 'created_at', j.created_at,
    'name', coalesce(pr.display_name, pr.username, 'عضو')) order by j.created_at desc), '[]'::jsonb) into out
  from public.majlis_join_requests j left join public.profiles pr on pr.id = j.user_id
  where j.room_id = p_room and j.status = 'pending';
  return out;
end $$;

create or replace function public.majlis_join_decide(p_room uuid, p_user uuid, p_approve boolean)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := auth.uid(); host uuid; nm text;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  select host_id into host from public.majlis_rooms where id = p_room;
  if me <> host and coalesce(private.m_role(p_room, me), '') <> 'moderator' then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.majlis_join_requests set status = case when p_approve then 'approved' else 'declined' end,
    decided_at = now(), decided_by = me
  where room_id = p_room and user_id = p_user and status = 'pending';
  if p_approve then
    insert into public.majlis_members(room_id, user_id, role) values (p_room, p_user, 'listener')
      on conflict (room_id, user_id) do update set left_at = null where public.majlis_members.banned_by is null;
  end if;
  select coalesce(display_name, username, 'المجلس') into nm from public.profiles where id = host;
  insert into public.notifications(recipient_id, actor_id, kind, payload)
    values (p_user, host, 'majlis_join', jsonb_build_object(
      'title', 'المجلس',
      'body', case when p_approve then 'اتقبل طلب انضمامك لمجلس ' || nm || '. ادخل شارك.'
                       else 'طلب انضمامك لمجلس ' || nm || ' ماتقبلش.' end,
      'room_id', p_room, 'approved', p_approve));
  return jsonb_build_object('ok', true);
end $$;

-- join_room: لو المضيف مفعّل الموافقة على الانضمام، الطلب يستنى بدل ما يدخل
create or replace function public.join_room(p_room uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := auth.uid(); r public.majlis_rooms; cfg jsonb; cnt int; invited boolean; already boolean; need_approve boolean;
begin
  perform set_config('wanas.rpc','1',true);
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  select * into r from public.majlis_rooms where id = p_room;
  if not found then raise exception 'room not found' using errcode = 'P0002'; end if;
  if not private.m_live(p_room) then raise exception 'room ended' using errcode = '42501'; end if;
  if r.host_id <> me then
    if private.m_banned(p_room, me) then raise exception 'banned' using errcode = '42501'; end if;
    cfg := coalesce(r.settings, '{}'::jsonb);
    invited := exists (select 1 from public.majlis_invites where room_id = p_room and user_id = me);
    already := exists (select 1 from public.majlis_members where room_id = p_room and user_id = me and left_at is null);
    if coalesce(r.visibility,'public') = 'private' and not invited and not already then raise exception 'invite only' using errcode = '42501'; end if;
    if coalesce(cfg->>'joinPolicy','all') = 'followers' and not invited and not already
       and not exists (select 1 from public.follows f where f.follower_id = me and f.followed_id = r.host_id) then
      raise exception 'followers only' using errcode = '42501'; end if;
    if coalesce((cfg->>'locked')::boolean, false) and not exists (select 1 from public.majlis_members where room_id = p_room and user_id = me) then
      raise exception 'room locked' using errcode = '42501'; end if;
    select count(*) into cnt from public.majlis_members where room_id = p_room and left_at is null;
    if coalesce((cfg->>'maxAttendees')::int, 0) > 0 and cnt >= (cfg->>'maxAttendees')::int and not already then
      raise exception 'room full' using errcode = '42501'; end if;
    -- الموافقة على الانضمام: إعداد الغرفة، وإلا اختيار المضيف العام
    need_approve := private.majlis_pref_bool(r.host_id, p_room, 'approveJoin', false);
    if need_approve and not invited and not already then
      insert into public.majlis_join_requests(room_id, user_id, status) values (p_room, me, 'pending')
        on conflict (room_id, user_id) do nothing;
      return jsonb_build_object('ok', false, 'pending', true, 'role', null);
    end if;
  end if;
  insert into public.majlis_members(room_id, user_id, role) values (p_room, me, case when r.host_id = me then 'host' else 'listener' end)
  on conflict (room_id, user_id) do update set left_at = null where public.majlis_members.banned_by is null;
  return jsonb_build_object('ok', true, 'role', private.m_role(p_room, me));
end $$;

grant execute on function public.majlis_poll_create(uuid, text, jsonb, boolean) to authenticated;
grant execute on function public.majlis_poll_vote(uuid, integer) to authenticated;
grant execute on function public.majlis_poll_close(uuid) to authenticated;
grant execute on function public.majlis_polls_list(uuid) to authenticated;
grant execute on function public.majlis_join_requests_list(uuid) to authenticated;
grant execute on function public.majlis_join_decide(uuid, uuid, boolean) to authenticated;

-- realtime للاستطلاعات وطلبات الانضمام
do $$ begin alter publication supabase_realtime add table public.majlis_polls; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.majlis_poll_votes; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.majlis_join_requests; exception when others then null; end $$;
