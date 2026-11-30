-- ضيف في البث: ضيف واحد في كل مرة. المشاهد بيطلب أو المضيف بيدعو، والمضيف بيكتم أو بينهي.
create table if not exists public.live_guests (
  session_id uuid not null references public.live_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'requested' check (status in ('requested','invited','live','ended','declined')),
  muted_by_host boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (session_id, user_id)
);
alter table public.live_guests enable row level security;
drop policy if exists lg_select on public.live_guests;
create policy lg_select on public.live_guests for select to authenticated using (
  user_id = auth.uid() or exists (select 1 from public.live_sessions s where s.id = session_id and s.host_id = auth.uid()));
do $$ begin
  begin alter publication supabase_realtime add table public.live_guests; exception when duplicate_object then null; end;
end $$;

create or replace function public.live_guest_request(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'auth' using errcode = '42501'; end if;
  if not exists (select 1 from public.live_sessions s where s.id = p_id and s.status = 'live' and s.host_id <> uid and s.guests_on and private.can_see_live(s.id)) then
    raise exception 'guests_off' using errcode = '42501';
  end if;
  insert into public.live_guests(session_id, user_id, status) values (p_id, uid, 'requested')
  on conflict (session_id, user_id) do update set status = 'requested', muted_by_host = false, updated_at = now()
    where public.live_guests.status in ('ended','declined');
end $$;

create or replace function public.live_guest_invite(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if not exists (select 1 from public.live_sessions s where s.id = p_id and s.host_id = uid and s.status = 'live') then raise exception 'not_host' using errcode = '42501'; end if;
  if not exists (select 1 from public.live_sessions s where s.id = p_id and s.guests_on) then raise exception 'guests_off' using errcode = '42501'; end if;
  if p_user = uid then raise exception 'self' using errcode = '22023'; end if;
  if exists (select 1 from public.live_guests g where g.session_id = p_id and g.status = 'live' and g.user_id <> p_user) then raise exception 'guest_busy' using errcode = '23505'; end if;
  insert into public.live_guests(session_id, user_id, status) values (p_id, p_user, 'invited')
  on conflict (session_id, user_id) do update set status = 'invited', muted_by_host = false, updated_at = now() where public.live_guests.status <> 'live';
end $$;

-- المضيف بيقبل طلب مشاهد = دعوة؛ المشاهد المدعو بيقبل أو يرفض
create or replace function public.live_guest_respond(p_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if not exists (select 1 from public.live_guests g join public.live_sessions s on s.id = g.session_id where g.session_id = p_id and g.user_id = uid and g.status = 'invited' and s.status = 'live') then
    raise exception 'no_invite' using errcode = '42501';
  end if;
  if p_accept then
    if exists (select 1 from public.live_guests g where g.session_id = p_id and g.status = 'live' and g.user_id <> uid) then raise exception 'guest_busy' using errcode = '23505'; end if;
    update public.live_guests set status = 'live', muted_by_host = false, updated_at = now() where session_id = p_id and user_id = uid;
  else
    update public.live_guests set status = 'declined', updated_at = now() where session_id = p_id and user_id = uid;
  end if;
end $$;

-- إنهاء مشاركة الضيف: المضيف لأي ضيف، والضيف لنفسه، والمشاهد بيلغي طلبه
create or replace function public.live_guest_end(p_id uuid, p_user uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); tgt uuid := coalesce(p_user, auth.uid()); is_host boolean;
begin
  select exists (select 1 from public.live_sessions s where s.id = p_id and s.host_id = uid) into is_host;
  if tgt <> uid and not is_host then raise exception 'not_host' using errcode = '42501'; end if;
  update public.live_guests set status = 'ended', muted_by_host = false, updated_at = now() where session_id = p_id and user_id = tgt and status in ('requested','invited','live');
end $$;

create or replace function public.live_guest_mute(p_id uuid, p_user uuid, p_muted boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.live_sessions s where s.id = p_id and s.host_id = auth.uid() and s.status = 'live') then raise exception 'not_host' using errcode = '42501'; end if;
  update public.live_guests set muted_by_host = p_muted, updated_at = now() where session_id = p_id and user_id = p_user and status = 'live';
end $$;

revoke all on function public.live_guest_request(uuid), public.live_guest_invite(uuid,uuid), public.live_guest_respond(uuid,boolean), public.live_guest_end(uuid,uuid), public.live_guest_mute(uuid,uuid,boolean) from public, anon;
grant execute on function public.live_guest_request(uuid), public.live_guest_invite(uuid,uuid), public.live_guest_respond(uuid,boolean), public.live_guest_end(uuid,uuid), public.live_guest_mute(uuid,uuid,boolean) to authenticated;
