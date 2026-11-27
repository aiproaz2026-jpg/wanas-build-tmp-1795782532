-- Majlis extras: Q&A mode, invite-only / followers-only joining, highlight markers.
create table if not exists public.majlis_questions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.majlis_rooms(id) on delete cascade,
  author_id uuid not null,
  body text not null check (char_length(body) between 3 and 280),
  votes int not null default 0,
  picked_at timestamptz,
  answered_at timestamptz,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists majlis_questions_room_idx on public.majlis_questions(room_id, created_at);
create table if not exists public.majlis_question_votes (
  question_id uuid not null references public.majlis_questions(id) on delete cascade,
  user_id uuid not null,
  primary key (question_id, user_id)
);
create table if not exists public.majlis_invites (
  room_id uuid not null references public.majlis_rooms(id) on delete cascade,
  user_id uuid not null,
  invited_by uuid not null,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create table if not exists public.majlis_highlights (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.majlis_rooms(id) on delete cascade,
  marked_by uuid not null,
  at_seconds int not null default 0,
  label text,
  created_at timestamptz not null default now()
);
alter table public.majlis_questions enable row level security;
alter table public.majlis_question_votes enable row level security;
alter table public.majlis_invites enable row level security;
alter table public.majlis_highlights enable row level security;
drop policy if exists mq_read on public.majlis_questions;
create policy mq_read on public.majlis_questions for select to authenticated using (private.can_read_room(room_id) and not hidden);
drop policy if exists mqv_read on public.majlis_question_votes;
create policy mqv_read on public.majlis_question_votes for select to authenticated using (user_id = auth.uid());
drop policy if exists mi_read on public.majlis_invites;
create policy mi_read on public.majlis_invites for select to authenticated using (user_id = auth.uid() or invited_by = auth.uid());
drop policy if exists mh_read on public.majlis_highlights;
create policy mh_read on public.majlis_highlights for select to authenticated using (private.can_read_room(room_id));
revoke insert, update, delete on public.majlis_questions, public.majlis_question_votes, public.majlis_invites, public.majlis_highlights from anon, authenticated;

-- private rooms are also readable by invited users
create or replace function private.can_read_room(p_room uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.majlis_rooms r where r.id = p_room and (
      coalesce(r.visibility,'public') <> 'private'
      or r.host_id = auth.uid()
      or exists (select 1 from public.majlis_invites i where i.room_id = r.id and i.user_id = auth.uid())
      or exists (select 1 from public.majlis_members m where m.room_id = r.id and m.user_id = auth.uid() and m.left_at is null)));
$$;

-- joining: private = invite only; settings.joinPolicy 'followers' = must follow the host (or be invited)
create or replace function public.join_room(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.majlis_rooms; cfg jsonb; cnt int; invited boolean; already boolean;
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
  end if;
  insert into public.majlis_members(room_id, user_id, role) values (p_room, me, case when r.host_id = me then 'host' else 'listener' end)
  on conflict (room_id, user_id) do update set left_at = null where public.majlis_members.banned_by is null;
  return jsonb_build_object('ok', true, 'role', private.m_role(p_room, me));
end $$;

create or replace function public.invite_to_room(p_room uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(private.m_role(p_room, auth.uid()),'') not in ('host','moderator') then raise exception 'staff only' using errcode = '42501'; end if;
  if not private.m_live(p_room) then raise exception 'room ended' using errcode = '42501'; end if;
  if private.m_banned(p_room, p_target) then raise exception 'banned' using errcode = '42501'; end if;
  insert into public.majlis_invites(room_id, user_id, invited_by) values (p_room, p_target, auth.uid()) on conflict do nothing;
  insert into public.notifications (recipient_id, actor_id, kind, payload)
    select p_target, auth.uid(), 'council', jsonb_build_object('council_id', p_room, 'title', left(r.title, 80), 'invite', true)
    from public.majlis_rooms r where r.id = p_room;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ask_question(p_room uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); id uuid; b text := btrim(coalesce(p_body,''));
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  if private.m_role(p_room, me) is null or private.m_banned(p_room, me) or not private.m_live(p_room) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not coalesce((select (r.settings->>'qa')::boolean from public.majlis_rooms r where r.id = p_room), false) then raise exception 'qa off' using errcode = '42501'; end if;
  if char_length(b) < 3 or char_length(b) > 280 then raise exception 'bad question' using errcode = '22023'; end if;
  if (select count(*) from public.majlis_questions where room_id = p_room and author_id = me and created_at > now() - interval '1 minute') >= 3 then
    raise exception 'slow down' using errcode = '42501'; end if;
  insert into public.majlis_questions(room_id, author_id, body) values (p_room, me, b) returning majlis_questions.id into id;
  return jsonb_build_object('ok', true, 'id', id);
end $$;

create or replace function public.vote_question(p_question uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); q public.majlis_questions; had boolean;
begin
  select * into q from public.majlis_questions where id = p_question and not hidden;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if private.m_role(q.room_id, me) is null or private.m_banned(q.room_id, me) or not private.m_live(q.room_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.majlis_question_votes where question_id = p_question and user_id = me returning true into had;
  if had then update public.majlis_questions set votes = greatest(votes - 1, 0) where id = p_question;
  else insert into public.majlis_question_votes(question_id, user_id) values (p_question, me); update public.majlis_questions set votes = votes + 1 where id = p_question; end if;
  return jsonb_build_object('ok', true, 'voted', not coalesce(had, false));
end $$;

create or replace function public.pick_question(p_question uuid, p_on boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.majlis_questions;
begin
  select * into q from public.majlis_questions where id = p_question;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if coalesce(private.m_role(q.room_id, auth.uid()),'') not in ('host','moderator') then raise exception 'staff only' using errcode = '42501'; end if;
  if p_on then update public.majlis_questions set picked_at = null where room_id = q.room_id and picked_at is not null; end if;
  update public.majlis_questions set picked_at = case when p_on then now() else null end where id = p_question;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.finish_question(p_question uuid, p_hide boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.majlis_questions;
begin
  select * into q from public.majlis_questions where id = p_question;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if coalesce(private.m_role(q.room_id, auth.uid()),'') not in ('host','moderator') then raise exception 'staff only' using errcode = '42501'; end if;
  update public.majlis_questions set answered_at = now(), picked_at = null, hidden = p_hide where id = p_question;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.mark_highlight(p_room uuid, p_label text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare started timestamptz;
begin
  if coalesce(private.m_role(p_room, auth.uid()),'') not in ('host','moderator') then raise exception 'staff only' using errcode = '42501'; end if;
  if not private.m_live(p_room) then raise exception 'room ended' using errcode = '42501'; end if;
  select coalesce(created_at, now()) into started from public.majlis_rooms where id = p_room;
  insert into public.majlis_highlights(room_id, marked_by, at_seconds, label)
    values (p_room, auth.uid(), greatest(extract(epoch from (now() - started))::int, 0), left(nullif(btrim(coalesce(p_label,'')),''), 80));
  return jsonb_build_object('ok', true);
end $$;

do $$ declare f text; begin
  foreach f in array array['join_room(uuid)','invite_to_room(uuid,uuid)','ask_question(uuid,text)','vote_question(uuid)','pick_question(uuid,boolean)','finish_question(uuid,boolean)','mark_highlight(uuid,text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
  begin alter publication supabase_realtime add table public.majlis_questions; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.majlis_highlights; exception when duplicate_object then null; end;
end $$;
