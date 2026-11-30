-- البث المباشر: المضيف يقفل/يفتح التعليقات والتفاعلات والضيوف + تفاعلات متعددة (الخادم هو اللي بيفرض)
alter table public.live_sessions add column if not exists comments_on boolean not null default true;
alter table public.live_sessions add column if not exists reactions_on boolean not null default true;
alter table public.live_sessions add column if not exists guests_on boolean not null default true;

create or replace function public.live_settings(p_id uuid, p_comments boolean default null, p_reactions boolean default null, p_guests boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.live_sessions set
    comments_on = coalesce(p_comments, comments_on),
    reactions_on = coalesce(p_reactions, reactions_on),
    guests_on = coalesce(p_guests, guests_on)
  where id = p_id and host_id = auth.uid() and status = 'live';
  if not found then raise exception 'not_host' using errcode = '42501'; end if;
end $$;

create or replace function public.live_comment(p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b text := left(trim(coalesce(p_body,'')), 300); s public.live_sessions;
begin
  if uid is null or b = '' then return; end if;
  if not private.can_see_live(p_id) then raise exception 'no' using errcode = '42501'; end if;
  select * into s from public.live_sessions where id = p_id and status = 'live';
  if not found then return; end if;
  if not s.comments_on and s.host_id <> uid then raise exception 'comments_off' using errcode = 'P0001'; end if;
  insert into public.live_comments(session_id, user_id, kind, body) values (p_id, uid, 'comment', b);
end $$;

create or replace function public.live_react(p_id uuid, p_kind text default 'heart', p_n integer default 1) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); s public.live_sessions;
begin
  if uid is null or not private.can_see_live(p_id) then return; end if;
  if coalesce(p_kind,'heart') not in ('heart','fire','star','bolt') then raise exception 'bad_kind' using errcode = '22023'; end if;
  select * into s from public.live_sessions where id = p_id and status = 'live';
  if not found then return; end if;
  if not s.reactions_on and s.host_id <> uid then raise exception 'reactions_off' using errcode = 'P0001'; end if;
  update public.live_sessions set likes_count = likes_count + greatest(1, least(coalesce(p_n,1), 30)) where id = p_id;
end $$;

create or replace function public.live_like(p_id uuid, p_n integer default 1) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.live_react(p_id, 'heart', p_n);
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
  return jsonb_build_object('status', case when s.status = 'live' and not fresh and s.host_id <> uid then 'ended' else s.status end, 'viewers', v, 'likes', s.likes_count,
    'comments', s.comments_on, 'reactions', s.reactions_on, 'guests', s.guests_on);
end $$;

revoke all on function public.live_settings(uuid,boolean,boolean,boolean), public.live_react(uuid,text,integer) from public, anon;
grant execute on function public.live_settings(uuid,boolean,boolean,boolean), public.live_react(uuid,text,integer) to authenticated;
