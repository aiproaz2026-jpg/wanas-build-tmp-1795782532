-- Unknown senders land in طلبات الونسة by default: a missing message_settings row now means "friends only", not "everyone".
-- Self-chat stays allowed. Explicit 'everyone' still delivers directly.
create or replace function private.dm_insert_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare who text; started_by_recipient boolean; are_friends boolean; st text;
begin
  if auth.uid() is null then return new; end if;
  if new.sender_id = new.recipient_id then return new; end if;
  if exists (select 1 from public.blocks b where b.blocker_id is not null and
      ((b.blocker_id = new.sender_id and b.blocked_id = new.recipient_id) or (b.blocker_id = new.recipient_id and b.blocked_id = new.sender_id))) then
    raise exception 'blocked' using errcode = '42501', hint = 'مينفعش تبعت رسالة لشخص محظور';
  end if;
  select ms.who_can_message into who from public.message_settings ms where ms.user_id = new.recipient_id;
  who := coalesce(who, 'friends');
  if who <> 'everyone' then
    select r.status into st from public.message_requests r where r.sender_id = new.sender_id and r.recipient_id = new.recipient_id;
    select exists (select 1 from public.direct_messages d where d.sender_id = new.recipient_id and d.recipient_id = new.sender_id) into started_by_recipient;
    select exists (select 1 from public.friend_requests f where f.status = 'accepted' and
      ((f.from_user::text = new.sender_id::text and f.to_user::text = new.recipient_id::text) or (f.from_user::text = new.recipient_id::text and f.to_user::text = new.sender_id::text))) into are_friends;
    if not started_by_recipient and st is distinct from 'accepted' and (who = 'nobody' or not are_friends) then
      insert into public.message_requests(sender_id, recipient_id) values (new.sender_id, new.recipient_id) on conflict do nothing;
    end if;
  end if;
  return new;
end $$;
