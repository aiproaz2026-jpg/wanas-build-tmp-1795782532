-- Stream B: message requests (طلبات الونسة). Not-allowed senders are held in a folder instead of being rejected.
create table if not exists public.message_requests (
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  primary key (sender_id, recipient_id)
);
alter table public.message_requests enable row level security;
drop policy if exists message_requests_read on public.message_requests;
create policy message_requests_read on public.message_requests for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());
grant select on public.message_requests to authenticated;

create or replace function private.dm_insert_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare who text; started_by_recipient boolean; are_friends boolean; st text;
begin
  if auth.uid() is null then return new; end if;
  if exists (select 1 from public.blocks b where b.blocker_id is not null and
      ((b.blocker_id = new.sender_id and b.blocked_id = new.recipient_id) or (b.blocker_id = new.recipient_id and b.blocked_id = new.sender_id))) then
    raise exception 'blocked' using errcode = '42501', hint = 'مينفعش تبعت رسالة لشخص محظور';
  end if;
  select ms.who_can_message into who from public.message_settings ms where ms.user_id = new.recipient_id;
  if coalesce(who, 'everyone') <> 'everyone' then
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

-- recipient answers a request: accept (moves to normal chats) or decline (stays hidden, sender not told)
create or replace function public.respond_message_request(p_sender uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.message_requests set status = case when p_accept then 'accepted' else 'declined' end, decided_at = now()
  where sender_id = p_sender and recipient_id = auth.uid();
end $$;

-- what the sender sees for a given peer: 'pending' => "في انتظار القبول". Declined is reported as pending (sender not told).
create or replace function public.message_request_status(p_peer uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when r.status = 'accepted' then 'accepted' else 'pending' end
  from public.message_requests r where r.sender_id = auth.uid() and r.recipient_id = p_peer;
$$;

-- peers whose messages to me are held (pending or declined) — the main list hides them; the requests folder shows pending ones
create or replace function public.held_message_peers() returns table(peer_id uuid, status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.sender_id, r.status, r.created_at from public.message_requests r
  where r.recipient_id = auth.uid() and r.status in ('pending','declined');
$$;
grant execute on function public.respond_message_request(uuid, boolean), public.message_request_status(uuid), public.held_message_peers() to authenticated;
