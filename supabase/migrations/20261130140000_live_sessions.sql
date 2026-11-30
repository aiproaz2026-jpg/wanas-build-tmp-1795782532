-- البث المباشر: جداول مستقلة عن المجالس والمكالمات
create table if not exists public.live_sessions (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  visibility text not null default 'public',
  status text not null default 'live',
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  heartbeat_at timestamptz not null default now(),
  likes_count integer not null default 0,
  peak_viewers integer not null default 0
);
create index if not exists live_sessions_active_idx on public.live_sessions(status, heartbeat_at desc);
create index if not exists live_sessions_host_idx on public.live_sessions(host_id, started_at desc);
create table if not exists public.live_comments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.live_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'comment',
  body text,
  created_at timestamptz not null default now()
);
create index if not exists live_comments_session_idx on public.live_comments(session_id, created_at);
create table if not exists public.live_viewers (
  session_id uuid not null references public.live_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  left_at timestamptz,
  primary key (session_id, user_id)
);
alter table public.live_sessions enable row level security;
alter table public.live_comments enable row level security;
alter table public.live_viewers enable row level security;

create or replace function private.can_see_live(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.live_sessions s where s.id = p_session and (
    s.host_id = auth.uid() or s.visibility = 'public'
    or (s.visibility = 'followers' and exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.followed_id = s.host_id))));
$$;
drop policy if exists ls_select on public.live_sessions;
create policy ls_select on public.live_sessions for select to authenticated using (private.can_see_live(id));
drop policy if exists lc_select on public.live_comments;
create policy lc_select on public.live_comments for select to authenticated using (private.can_see_live(session_id));
drop policy if exists lv_select on public.live_viewers;
create policy lv_select on public.live_viewers for select to authenticated using (user_id = auth.uid() or exists (select 1 from public.live_sessions s where s.id = session_id and s.host_id = auth.uid()));

create or replace function public.start_live(p_title text, p_visibility text default 'public') returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); sid uuid; vis text := coalesce(p_visibility,'public');
begin
  if uid is null then raise exception 'auth' using errcode = '42501'; end if;
  if vis not in ('public','followers','private') then vis := 'public'; end if;
  update public.live_sessions set status = 'ended', ended_at = now() where host_id = uid and status = 'live';
  insert into public.live_sessions(host_id, title, visibility) values (uid, left(coalesce(nullif(trim(p_title),''),'live'),80), vis) returning id into sid;
  if vis <> 'private' then
    insert into public.notifications(recipient_id, actor_id, kind, payload)
      select f.follower_id, uid, 'live', jsonb_build_object('live_id', sid, 'title', left(p_title, 80))
      from public.follows f where f.followed_id = uid limit 1000;
  end if;
  return sid;
end $$;

create or replace function public.end_live(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.live_sessions set status = 'ended', ended_at = now() where id = p_id and host_id = auth.uid() and status = 'live';
end $$;

create or replace function public.live_ping(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); s public.live_sessions; v integer; fresh boolean; had boolean;
begin
  select * into s from public.live_sessions where id = p_id;
  if not found or uid is null or not private.can_see_live(p_id) then return jsonb_build_object('status','gone'); end if;
  if s.host_id = uid then
    if s.status = 'live' then update public.live_sessions set heartbeat_at = now() where id = p_id; end if;
  elsif s.status = 'live' then
    select (left_at is null and last_seen > now() - interval '45 seconds') into had from public.live_viewers where session_id = p_id and user_id = uid;
    insert into public.live_viewers(session_id, user_id) values (p_id, uid)
      on conflict (session_id, user_id) do update set last_seen = now(), left_at = null;
    if had is distinct from true then insert into public.live_comments(session_id, user_id, kind) values (p_id, uid, 'join'); end if;
  end if;
  select count(*) into v from public.live_viewers where session_id = p_id and left_at is null and last_seen > now() - interval '45 seconds';
  if v > s.peak_viewers then update public.live_sessions set peak_viewers = v where id = p_id; end if;
  fresh := s.heartbeat_at > now() - interval '90 seconds';
  return jsonb_build_object('status', case when s.status = 'live' and not fresh and s.host_id <> uid then 'ended' else s.status end, 'viewers', v, 'likes', s.likes_count);
end $$;

create or replace function public.live_leave(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return; end if;
  update public.live_viewers set left_at = now() where session_id = p_id and user_id = uid and left_at is null;
  if found then insert into public.live_comments(session_id, user_id, kind) values (p_id, uid, 'leave'); end if;
end $$;

create or replace function public.live_comment(p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b text := left(trim(coalesce(p_body,'')), 300);
begin
  if uid is null or b = '' then return; end if;
  if not private.can_see_live(p_id) then raise exception 'no' using errcode = '42501'; end if;
  if not exists (select 1 from public.live_sessions where id = p_id and status = 'live') then return; end if;
  insert into public.live_comments(session_id, user_id, kind, body) values (p_id, uid, 'comment', b);
end $$;

create or replace function public.live_like(p_id uuid, p_n integer default 1) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.can_see_live(p_id) then return; end if;
  update public.live_sessions set likes_count = likes_count + greatest(1, least(coalesce(p_n,1), 30)) where id = p_id and status = 'live';
end $$;

revoke all on function public.start_live(text,text), public.end_live(uuid), public.live_ping(uuid), public.live_leave(uuid), public.live_comment(uuid,text), public.live_like(uuid,integer) from public, anon;
grant execute on function public.start_live(text,text), public.end_live(uuid), public.live_ping(uuid), public.live_leave(uuid), public.live_comment(uuid,text), public.live_like(uuid,integer) to authenticated;
do $$ begin
  begin alter publication supabase_realtime add table public.live_comments; exception when others then null; end;
  begin alter publication supabase_realtime add table public.live_sessions; exception when others then null; end;
end $$;
