CREATE OR REPLACE FUNCTION public.enqueue_push_for_dm()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  st text; held boolean := false; has_req boolean; first_dm boolean;
  uname text; preview text; ttl text;
begin
  if new.deleted_at is not null or new.recipient_id is null or new.sender_id = new.recipient_id then return new; end if;
  if exists (select 1 from public.blocks b where (b.blocker_id = new.recipient_id and b.blocked_id = new.sender_id)
                                              or (b.blocker_id = new.sender_id and b.blocked_id = new.recipient_id)) then return new; end if;
  if exists (select 1 from public.muted_users m where m.muter_id = new.recipient_id and m.muted_user_id = new.sender_id and (m.muted_until is null or m.muted_until > now())) then return new; end if;

  select r.status, true into st, has_req from public.message_requests r where r.sender_id = new.sender_id and r.recipient_id = new.recipient_id;
  if coalesce(has_req, false) and st is distinct from 'accepted' then
    if st = 'declined' then return new; end if;
    held := true;
    select count(*) = 1 into first_dm from public.direct_messages d where d.sender_id = new.sender_id and d.recipient_id = new.recipient_id;
    if not first_dm then return new; end if;
  end if;

  select coalesce(nullif(p.display_name, ''), p.username, 'ونس') into uname from public.profiles p where p.id = new.sender_id;
  preview := case
    when coalesce(new.media_type, '') like 'audio%' or new.media_type = 'voice' then 'رسالة صوتية'
    when coalesce(new.media_type, '') like 'image%' then 'صورة'
    when coalesce(new.media_type, '') like 'video%' then 'فيديو'
    when new.viewed_once then 'رسالة تُشاهد مرة واحدة'
    else left(coalesce(new.body, ''), 80) end;
  ttl := coalesce(uname, 'ونس');
  if held then ttl := 'ونس'; preview := 'طلب رسالة جديد'; end if;
  if not held and coalesce(private.pref_text(new.recipient_id, 'messages', 'mutePreview', 'false'), 'false') = 'true' then ttl := 'ونس'; preview := 'رسالة جديدة'; end if;

  insert into public.push_dispatch (user_id, token, title, body, data, status)
  select new.recipient_id, t.token, ttl, preview,
         jsonb_build_object('kind', case when held then 'message_request' else 'dm' end, 'sender_id', new.sender_id, 'message_id', new.id), 'pending'
    from public.push_tokens t
   where coalesce(t.user_id, t.recipient_id) = new.recipient_id
     and (t.token like 'ExponentPushToken[%' or t.token like 'fcm:%');
  return new;
exception when others then
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.enqueue_push_for_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  uid uuid := coalesce(new.recipient_id, new.user_id);
  uname text; body_text text; title_text text;
begin
  if uid is null or new.actor_id is not distinct from uid then return new; end if;
  if new.kind in ('council','live') and new.payload ? 'council_id' and coalesce(new.payload->>'invite','false') <> 'true'
     and coalesce(private.pref_text(uid, 'majlis', 'mutedDigest', 'false'), 'false') = 'true' then return new; end if;
  select coalesce(nullif(p.display_name, ''), p.username) into uname from public.profiles p where p.id = new.actor_id;
  body_text := coalesce(
    nullif(new.payload->>'text', ''),
    nullif(new.payload->>'body', ''),
    nullif(new.payload->>'message', ''),
    case new.kind
      when 'follow' then 'بدأ يتابعك'
      when 'like' then 'عمل لايك على منشورك'
      when 'applause' then 'صفّق على منشورك'
      when 'reply' then 'ردّ عليك'
      when 'comment' then 'علّق على منشورك'
      when 'message_request' then 'عندك طلب رسالة'
      when 'call' then 'مكالمة واردة'
      when 'prayer-alert' then 'وقت الأذان'
      when 'morning' then 'ونسة الصباح مستنياك'
      else 'عندك جديد على ونس'
    end);
  title_text := coalesce(nullif(new.title, ''), nullif(new.payload->>'title', ''), uname, 'ونس');
  insert into public.push_dispatch (notification_id, user_id, token, title, body, data, status)
  select new.id, uid, t.token, title_text, body_text,
         jsonb_build_object('notification_id', new.id, 'kind', new.kind, 'post_id', new.post_id,
                            'chat_id', new.payload->>'chat_id'),
         'pending'
    from public.push_tokens t
   where coalesce(t.user_id, t.recipient_id) = uid
     and (t.token like 'ExponentPushToken[%' or t.token like 'fcm:%');
  return new;
exception when others then
  return new;
end $function$
;

create or replace function private.majlis_notif_pref_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare uid uuid := coalesce(new.recipient_id, new.user_id);
begin
  if new.kind in ('council','live') and new.payload ? 'council_id' and coalesce(new.payload->>'invite','false') <> 'true'
     and uid is not null and coalesce(private.pref_text(uid, 'majlis', 'notifyMajlis', 'true'), 'true') = 'false' then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists aa_majlis_notif_pref on public.notifications;
create trigger aa_majlis_notif_pref before insert on public.notifications for each row execute function private.majlis_notif_pref_guard();

create or replace function public.send_majlis_digest() returns integer language plpgsql security definer set search_path = '' as $$
declare r record; total int := 0;
begin
  for r in
    select coalesce(n.recipient_id, n.user_id) as uid, count(*) as c
      from public.notifications n
     where n.kind in ('council','live') and n.payload ? 'council_id' and coalesce(n.payload->>'invite','false') <> 'true'
       and n.created_at > now() - interval '24 hours'
       and coalesce(private.pref_text(coalesce(n.recipient_id, n.user_id), 'majlis', 'mutedDigest', 'false'), 'false') = 'true'
     group by 1
  loop
    insert into public.push_dispatch (user_id, token, title, body, data, status)
    select r.uid, t.token, 'ونس', 'عندك ' || r.c || ' جديد في المجالس النهارده', jsonb_build_object('kind','majlis_digest'), 'pending'
      from public.push_tokens t where coalesce(t.user_id, t.recipient_id) = r.uid and (t.token like 'ExponentPushToken[%' or t.token like 'fcm:%');
    total := total + 1;
  end loop;
  return total;
end $$;
revoke all on function public.send_majlis_digest() from public, anon, authenticated;
