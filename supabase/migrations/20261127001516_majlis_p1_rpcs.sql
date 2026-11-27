-- Majlis P1: hand/invite/mute state + role-checked RPCs. Role names stay as in the schema: host > moderator (= cohost) > speaker > listener.
alter table public.majlis_members add column if not exists hand_raised_at timestamptz;
alter table public.majlis_members add column if not exists invited_to_speak boolean not null default false;
alter table public.majlis_members add column if not exists muted_by_mod boolean not null default false;

create or replace function private.m_role(p_room uuid, p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.majlis_rooms r where r.id = p_room and r.host_id = p_user) then 'host'
    else (select m.role from public.majlis_members m where m.room_id = p_room and m.user_id = p_user and m.left_at is null limit 1) end;
$$;
create or replace function private.m_banned(p_room uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.majlis_bans b where b.room_id = p_room and b.user_id = p_user)
      or exists (select 1 from public.majlis_members m where m.room_id = p_room and m.user_id = p_user and m.banned_by is not null);
$$;
create or replace function private.m_live(p_room uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.majlis_rooms r where r.id = p_room and coalesce(r.status,'') <> 'ended' and r.ended_at is null and r.deleted_at is null);
$$;
create or replace function private.m_slots_full(p_room uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.majlis_members m where m.room_id = p_room and m.left_at is null and m.role in ('host','speaker','moderator'))
       >= coalesce((select nullif(r.speaker_slots::text,'')::int from public.majlis_rooms r where r.id = p_room), 4);
$$;
revoke all on function private.m_role(uuid,uuid), private.m_banned(uuid,uuid), private.m_live(uuid), private.m_slots_full(uuid) from public, anon;

-- ban check on any insert (join), so a banned user can't rejoin by re-inserting
create or replace function private.majlis_member_role_guard()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare staff boolean; is_host boolean;
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('wanas.rpc', true), '') = '1' then return new; end if;  -- inside a checked majlis RPC
  if tg_op = 'INSERT' then
    select exists (select 1 from public.majlis_rooms r where r.id = new.room_id and r.host_id = auth.uid()) into is_host;
    if not is_host and private.m_banned(new.room_id, auth.uid()) then raise exception 'banned' using errcode = '42501'; end if;
    if new.role is distinct from 'listener' and not (is_host and new.role = 'host') then new.role := 'listener'; end if;
    new.hand_raised_at := null; new.invited_to_speak := false; new.muted_by_mod := false;
    return new;
  end if;
  if new.banned_by is distinct from old.banned_by and not private.is_room_staff(new.room_id, auth.uid()) then
    raise exception 'only staff can ban' using errcode = '42501';
  end if;
  if new.role is distinct from old.role then
    staff := private.is_room_staff(new.room_id, auth.uid());
    if not staff and new.role <> 'listener' then raise exception 'not allowed to change role' using errcode = '42501'; end if;
    if old.role = 'host' or new.role = 'host' then raise exception 'host role is fixed' using errcode = '42501'; end if;
    if (new.role = 'moderator' or old.role = 'moderator')
       and not exists (select 1 from public.majlis_rooms r where r.id = new.room_id and r.host_id = auth.uid())
       and new.user_id <> auth.uid() then
      raise exception 'only the host manages moderators' using errcode = '42501';
    end if;
  end if;
  if (new.muted_by_mod is distinct from old.muted_by_mod or new.invited_to_speak is distinct from old.invited_to_speak
      or new.hand_raised_at is distinct from old.hand_raised_at) and auth.uid() = new.user_id and not private.is_room_staff(new.room_id, auth.uid()) then
    raise exception 'use the room RPCs' using errcode = '42501';
  end if;
  return new;
end $function$;

-- NOTE: the direct UPDATE policy is removed by 1517 once the client uses the RPCs (kept here so older builds keep working).

create or replace function public.join_room(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.majlis_rooms; cfg jsonb; cnt int;
begin
  perform set_config('wanas.rpc','1',true);
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  select * into r from public.majlis_rooms where id = p_room;
  if not found then raise exception 'room not found' using errcode = 'P0002'; end if;
  if not private.m_live(p_room) then raise exception 'room ended' using errcode = '42501'; end if;
  if r.host_id <> me then
    if private.m_banned(p_room, me) then raise exception 'banned' using errcode = '42501'; end if;
    cfg := coalesce(r.settings, '{}'::jsonb);
    if coalesce((cfg->>'locked')::boolean, false) and not exists (select 1 from public.majlis_members where room_id = p_room and user_id = me) then
      raise exception 'room locked' using errcode = '42501'; end if;
    select count(*) into cnt from public.majlis_members where room_id = p_room and left_at is null;
    if coalesce((cfg->>'maxAttendees')::int, 0) > 0 and cnt >= (cfg->>'maxAttendees')::int
       and not exists (select 1 from public.majlis_members where room_id = p_room and user_id = me and left_at is null) then
      raise exception 'room full' using errcode = '42501'; end if;
  end if;
  insert into public.majlis_members(room_id, user_id, role) values (p_room, me, case when r.host_id = me then 'host' else 'listener' end)
  on conflict (room_id, user_id) do update set left_at = null where public.majlis_members.banned_by is null;
  return jsonb_build_object('ok', true, 'role', private.m_role(p_room, me));
end $$;

create or replace function public.leave_room(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('wanas.rpc','1',true);
  update public.majlis_members set left_at = now(), hand_raised_at = null, invited_to_speak = false
   where room_id = p_room and user_id = auth.uid();
  delete from public.majlis_requests where room_id = p_room and user_id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.raise_hand(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.majlis_rooms; pol text; ok boolean := true;
begin
  perform set_config('wanas.rpc','1',true);
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  select * into r from public.majlis_rooms where id = p_room;
  if not found or not private.m_live(p_room) then raise exception 'room ended' using errcode = '42501'; end if;
  if private.m_banned(p_room, me) then raise exception 'banned' using errcode = '42501'; end if;
  if coalesce(private.m_role(p_room, me), '') <> 'listener' then raise exception 'only listeners raise a hand' using errcode = '42501'; end if;
  pol := coalesce(r.settings->>'handPolicy', 'all');
  if pol = 'none' then raise exception 'hands closed' using errcode = '42501'; end if;
  if pol = 'followers' then
    ok := exists (select 1 from public.follows f where f.follower_id = me and f.followed_id = r.host_id);
  elsif pol = 'friends' then
    ok := exists (select 1 from public.friends f where (f.user_a::text = r.host_id::text and f.user_b::text = me::text) or (f.user_a::text = me::text and f.user_b::text = r.host_id::text));
  end if;
  if not ok then raise exception 'hand policy' using errcode = '42501'; end if;
  update public.majlis_members set hand_raised_at = now() where room_id = p_room and user_id = me and left_at is null;
  insert into public.majlis_requests(room_id, user_id, status) values (p_room, me, 'pending')
    on conflict (room_id, user_id) do update set status = 'pending';
  if coalesce((r.settings->>'autoAccept')::boolean, false) and not private.m_slots_full(p_room) then
    update public.majlis_members set role = 'speaker', hand_raised_at = null where room_id = p_room and user_id = me;
    update public.majlis_requests set status = 'approved' where room_id = p_room and user_id = me;
    return jsonb_build_object('ok', true, 'auto', true);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.lower_hand(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('wanas.rpc','1',true);
  update public.majlis_members set hand_raised_at = null where room_id = p_room and user_id = auth.uid();
  delete from public.majlis_requests where room_id = p_room and user_id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;

create or replace function private.m_staff_target(p_room uuid, p_target uuid, p_allow_self boolean default false) returns text
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); mine text; theirs text;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  mine := private.m_role(p_room, me);
  if mine not in ('host','moderator') then raise exception 'staff only' using errcode = '42501'; end if;
  if not private.m_live(p_room) then raise exception 'room ended' using errcode = '42501'; end if;
  if p_target = me and not p_allow_self then raise exception 'not yourself' using errcode = '42501'; end if;
  theirs := private.m_role(p_room, p_target);
  if theirs is null then raise exception 'not in room' using errcode = 'P0002'; end if;
  if theirs = 'host' then raise exception 'host is fixed' using errcode = '42501'; end if;
  if mine = 'moderator' and theirs = 'moderator' then raise exception 'moderators can not act on moderators' using errcode = '42501'; end if;
  return theirs;
end $$;
revoke all on function private.m_staff_target(uuid,uuid,boolean) from public, anon;

create or replace function public.invite_to_speak(p_room uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text := private.m_staff_target(p_room, p_target);
begin
  perform set_config('wanas.rpc','1',true);
  if t <> 'listener' then raise exception 'target is not a listener' using errcode = '42501'; end if;
  if private.m_banned(p_room, p_target) then raise exception 'banned' using errcode = '42501'; end if;
  update public.majlis_members set invited_to_speak = true where room_id = p_room and user_id = p_target;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.accept_invite(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); inv boolean;
begin
  perform set_config('wanas.rpc','1',true);
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  if not private.m_live(p_room) or private.m_banned(p_room, me) then raise exception 'not allowed' using errcode = '42501'; end if;
  select invited_to_speak into inv from public.majlis_members where room_id = p_room and user_id = me and left_at is null and role = 'listener';
  if not coalesce(inv, false) then raise exception 'no invite' using errcode = '42501'; end if;
  if private.m_slots_full(p_room) then raise exception 'stage full' using errcode = '42501'; end if;
  update public.majlis_members set role = 'speaker', invited_to_speak = false, hand_raised_at = null where room_id = p_room and user_id = me;
  delete from public.majlis_requests where room_id = p_room and user_id = me;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.decline_invite(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('wanas.rpc','1',true);
  update public.majlis_members set invited_to_speak = false where room_id = p_room and user_id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.approve_hand(p_room uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text := private.m_staff_target(p_room, p_target); h timestamptz;
begin
  perform set_config('wanas.rpc','1',true);
  if t <> 'listener' then raise exception 'target is not a listener' using errcode = '42501'; end if;
  select hand_raised_at into h from public.majlis_members where room_id = p_room and user_id = p_target;
  if h is null then raise exception 'no raised hand' using errcode = '42501'; end if;
  if private.m_banned(p_room, p_target) then raise exception 'banned' using errcode = '42501'; end if;
  if private.m_slots_full(p_room) then raise exception 'stage full' using errcode = '42501'; end if;
  update public.majlis_members set role = 'speaker', hand_raised_at = null, invited_to_speak = false where room_id = p_room and user_id = p_target;
  update public.majlis_requests set status = 'approved' where room_id = p_room and user_id = p_target;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.decline_hand(p_room uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text := private.m_staff_target(p_room, p_target);
begin
  perform set_config('wanas.rpc','1',true);
  update public.majlis_members set hand_raised_at = null where room_id = p_room and user_id = p_target;
  update public.majlis_requests set status = 'declined' where room_id = p_room and user_id = p_target;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.move_to_audience(p_room uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t text;
begin
  perform set_config('wanas.rpc','1',true);
  if p_target = me then
    if private.m_role(p_room, me) in ('speaker','moderator') then
      update public.majlis_members set role = 'listener', muted_by_mod = false where room_id = p_room and user_id = me;
    end if;
    return jsonb_build_object('ok', true);
  end if;
  t := private.m_staff_target(p_room, p_target);
  update public.majlis_members set role = 'listener', hand_raised_at = null, invited_to_speak = false where room_id = p_room and user_id = p_target;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.set_cohost(p_room uuid, p_target uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  perform set_config('wanas.rpc','1',true);
  if private.m_role(p_room, auth.uid()) is distinct from 'host' then raise exception 'host only' using errcode = '42501'; end if;
  t := private.m_staff_target(p_room, p_target);
  if p_on then
    update public.majlis_members set role = 'moderator', hand_raised_at = null, invited_to_speak = false where room_id = p_room and user_id = p_target;
  elsif t = 'moderator' then
    update public.majlis_members set role = 'speaker' where room_id = p_room and user_id = p_target;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.mod_mute(p_room uuid, p_target uuid, p_muted boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text := private.m_staff_target(p_room, p_target);
begin
  perform set_config('wanas.rpc','1',true);
  if t = 'listener' then raise exception 'listeners are already muted' using errcode = '42501'; end if;
  update public.majlis_members set muted_by_mod = p_muted where room_id = p_room and user_id = p_target;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.remove_from_room(p_room uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text := private.m_staff_target(p_room, p_target);
begin
  perform set_config('wanas.rpc','1',true);
  insert into public.majlis_bans(room_id, user_id, banned_by) values (p_room, p_target, auth.uid()::text)
    on conflict (room_id, user_id) do nothing;
  update public.majlis_members set left_at = now(), banned_by = auth.uid()::text, role = 'listener', hand_raised_at = null, invited_to_speak = false, muted_by_mod = false
   where room_id = p_room and user_id = p_target;
  delete from public.majlis_requests where room_id = p_room and user_id = p_target;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.end_room(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('wanas.rpc','1',true);
  if private.m_role(p_room, auth.uid()) is distinct from 'host' then raise exception 'host only' using errcode = '42501'; end if;
  update public.majlis_rooms set status = 'ended', is_live = false, ended_at = coalesce(ended_at, now()) where id = p_room;
  update public.majlis_members set left_at = coalesce(left_at, now()), hand_raised_at = null, invited_to_speak = false where room_id = p_room;
  return jsonb_build_object('ok', true);
end $$;

do $$ declare f text; begin
  foreach f in array array['join_room(uuid)','leave_room(uuid)','raise_hand(uuid)','lower_hand(uuid)','invite_to_speak(uuid,uuid)','accept_invite(uuid)','decline_invite(uuid)','approve_hand(uuid,uuid)','decline_hand(uuid,uuid)','move_to_audience(uuid,uuid)','set_cohost(uuid,uuid,boolean)','mod_mute(uuid,uuid,boolean)','remove_from_room(uuid,uuid)','end_room(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- realtime for the roster
do $$ begin
  begin alter publication supabase_realtime add table public.majlis_members; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.majlis_requests; exception when duplicate_object then null; end;
end $$;
