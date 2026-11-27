-- Stream D: pushes for direct + group messages (idempotent). Majlis (public rooms) is intentionally not pushed.
-- Respects: blocks, mutes, held message requests (one generic "request" push), deleted messages.
-- Quiet/prayer silencing and locked-chat generic text are applied by the push-drain function.
create or replace function public.enqueue_push_for_dm() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  st text; held boolean := false; has_req boolean; first_dm boolean;
  uname text; preview text; ttl text;
begin
  if new.deleted_at is not null or new.recipient_id is null or new.sender_id = new.recipient_id then return new; end if;
  if exists (select 1 from public.blocks b where (b.blocker_id = new.recipient_id and b.blocked_id = new.sender_id)
                                              or (b.blocker_id = new.sender_id and b.blocked_id = new.recipient_id)) then return new; end if;
  if exists (select 1 from public.muted_users m where m.muter_id = new.recipient_id and m.muted_user_id = new.sender_id) then return new; end if;

  select r.status, true into st, has_req from public.message_requests r where r.sender_id = new.sender_id and r.recipient_id = new.recipient_id;
  if coalesce(has_req, false) and st is distinct from 'accepted' then
    if st = 'declined' then return new; end if;
    held := true;
    select count(*) = 1 into first_dm from public.direct_messages d where d.sender_id = new.sender_id and d.recipient_id = new.recipient_id;
    if not first_dm then return new; end if; -- held: only one generic push for the whole request
  end if;

  select coalesce(nullif(p.display_name, ''), p.username, 'ونس') into uname from public.profiles p where p.id = new.sender_id;
  preview := case
    when coalesce(new.media_type, '') like 'audio%' or new.media_type = 'voice' then '🎤 رسالة صوتية'
    when coalesce(new.media_type, '') like 'image%' then '📷 صورة'
    when coalesce(new.media_type, '') like 'video%' then '🎬 فيديو'
    when new.viewed_once then '👁 رسالة تُشاهد مرة واحدة'
    else left(coalesce(new.body, ''), 80) end;
  ttl := coalesce(uname, 'ونس');
  if held then ttl := 'ونس'; preview := 'طلب رسالة جديد'; end if;

  insert into public.push_dispatch (user_id, token, title, body, data, status)
  select new.recipient_id, t.token, ttl, preview,
         jsonb_build_object('kind', case when held then 'message_request' else 'dm' end, 'sender_id', new.sender_id, 'message_id', new.id), 'pending'
    from public.push_tokens t
   where coalesce(t.user_id, t.recipient_id) = new.recipient_id and t.token like 'ExponentPushToken[%';
  return new;
exception when others then
  return new; -- a push problem must never block sending a message
end $$;
revoke all on function public.enqueue_push_for_dm() from public, anon, authenticated;
drop trigger if exists trg_enqueue_push_dm on public.direct_messages;
create trigger trg_enqueue_push_dm after insert on public.direct_messages
  for each row execute function public.enqueue_push_for_dm();

create or replace function public.enqueue_push_for_group_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare uname text; gname text; preview text; sq uuid;
begin
  if new.deleted_at is not null or coalesce(new.kind, 'text') in ('system', 'join', 'leave') then return new; end if;
  select s.id, s.name into sq, gname from public.squads s where s.conversation_id = new.conversation_id limit 1;
  if sq is null then return new; end if;
  select coalesce(nullif(p.display_name, ''), p.username, 'ونس') into uname from public.profiles p where p.id = new.sender_id;
  preview := case
    when coalesce(new.media_type, '') like 'audio%' or new.media_type = 'voice' then '🎤 رسالة صوتية'
    when coalesce(new.media_type, '') like 'image%' then '📷 صورة'
    when coalesce(new.media_type, '') like 'video%' then '🎬 فيديو'
    else left(coalesce(new.body, ''), 80) end;
  insert into public.push_dispatch (user_id, token, title, body, data, status)
  select m.user_id, t.token, coalesce(gname, 'الشلة'), coalesce(uname, '') || ': ' || preview,
         jsonb_build_object('kind', 'group', 'squad_id', sq, 'sender_id', new.sender_id, 'message_id', new.id), 'pending'
    from public.squad_members m
    join public.push_tokens t on coalesce(t.user_id, t.recipient_id) = m.user_id and t.token like 'ExponentPushToken[%'
   where m.squad_id = sq and m.user_id is not null and m.user_id <> new.sender_id
     and coalesce(m.muted, false) = false
     and not exists (select 1 from public.blocks b where (b.blocker_id = m.user_id and b.blocked_id = new.sender_id))
     and not exists (select 1 from public.muted_users mu where mu.muter_id = m.user_id and mu.muted_user_id = new.sender_id);
  return new;
exception when others then
  return new;
end $$;
revoke all on function public.enqueue_push_for_group_message() from public, anon, authenticated;
drop trigger if exists trg_enqueue_push_group on public.group_messages;
create trigger trg_enqueue_push_group after insert on public.group_messages
  for each row execute function public.enqueue_push_for_group_message();
