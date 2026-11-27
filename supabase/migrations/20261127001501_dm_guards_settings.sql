-- Stream B (الونسة): server-side guards for direct messages + "who can message me".
create table if not exists public.message_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  who_can_message text not null default 'everyone' check (who_can_message in ('everyone','friends','nobody')),
  updated_at timestamptz not null default now()
);
alter table public.message_settings enable row level security;
drop policy if exists message_settings_own on public.message_settings;
create policy message_settings_own on public.message_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update on public.message_settings to authenticated;

create or replace function public.set_message_settings(p_who text) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if p_who not in ('everyone','friends','nobody') then raise exception 'bad value'; end if;
  insert into public.message_settings(user_id, who_can_message) values (auth.uid(), p_who)
  on conflict (user_id) do update set who_can_message = excluded.who_can_message, updated_at = now();
end $$;
create or replace function public.get_message_settings() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object('who_can_message', coalesce((select who_can_message from public.message_settings where user_id = auth.uid()), 'everyone'));
$$;
grant execute on function public.set_message_settings(text), public.get_message_settings() to authenticated;

create or replace function private.dm_insert_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare who text; started_by_recipient boolean; are_friends boolean;
begin
  if auth.uid() is null then return new; end if;
  if exists (select 1 from public.blocks b where b.blocker_id is not null and
      ((b.blocker_id = new.sender_id and b.blocked_id = new.recipient_id) or (b.blocker_id = new.recipient_id and b.blocked_id = new.sender_id))) then
    raise exception 'blocked' using errcode = '42501', hint = 'مينفعش تبعت رسالة لشخص محظور';
  end if;
  select ms.who_can_message into who from public.message_settings ms where ms.user_id = new.recipient_id;
  if coalesce(who, 'everyone') <> 'everyone' then
    select exists (select 1 from public.direct_messages d where d.sender_id = new.recipient_id and d.recipient_id = new.sender_id) into started_by_recipient;
    select exists (select 1 from public.friend_requests f where f.status = 'accepted' and
      ((f.from_user::text = new.sender_id::text and f.to_user::text = new.recipient_id::text) or (f.from_user::text = new.recipient_id::text and f.to_user::text = new.sender_id::text))) into are_friends;
    if not started_by_recipient and (who = 'nobody' or not are_friends) then
      raise exception 'recipient_not_accepting' using errcode = '42501', hint = 'الشخص ده مش بيستقبل رسائل منك';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists dm_insert_guard on public.direct_messages;
create trigger dm_insert_guard before insert on public.direct_messages for each row execute function private.dm_insert_guard();

create or replace function private.dm_update_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  if new.sender_id is distinct from old.sender_id or new.recipient_id is distinct from old.recipient_id or new.created_at is distinct from old.created_at then
    raise exception 'immutable columns' using errcode = '42501';
  end if;
  if auth.uid() = old.sender_id then
    -- sender: may edit/delete/pin/react, not forge receipts of the other side
    if new.read_at is distinct from old.read_at or new.delivered_at is distinct from old.delivered_at
       or new.played_at is distinct from old.played_at or new.viewed_at is distinct from old.viewed_at then
      raise exception 'receipts belong to the recipient' using errcode = '42501';
    end if;
  else
    -- recipient: receipts, reaction, pin only
    if new.body is distinct from old.body or new.media_url is distinct from old.media_url or new.media_type is distinct from old.media_type
       or new.reply_to is distinct from old.reply_to or new.disappear_after is distinct from old.disappear_after
       or new.viewed_once is distinct from old.viewed_once or new.deleted_at is distinct from old.deleted_at then
      raise exception 'only the sender can change this message' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists dm_update_guard on public.direct_messages;
create trigger dm_update_guard before update on public.direct_messages for each row execute function private.dm_update_guard();
