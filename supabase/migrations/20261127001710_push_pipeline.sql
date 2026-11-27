-- Stream D: make the push pipeline work on the rebuilt schema (idempotent).
-- The rebuilt push_dispatch lacked notification_id/attempts, and nothing filled the queue.
alter table public.push_dispatch add column if not exists notification_id uuid;
alter table public.push_dispatch add column if not exists attempts integer not null default 0;
create index if not exists push_dispatch_notification_idx on public.push_dispatch (notification_id);

create or replace function public.enqueue_push_for_notification() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := coalesce(new.recipient_id, new.user_id);
begin
  if uid is null or new.actor_id is not distinct from uid then return new; end if;
  insert into public.push_dispatch (notification_id, user_id, token, title, body, data, status)
  select new.id, uid, t.token,
         coalesce(nullif(new.title, ''), 'ونس'),
         coalesce(new.payload->>'text', new.payload->>'body', new.payload->>'message', ''),
         jsonb_build_object('notification_id', new.id, 'kind', new.kind, 'post_id', new.post_id),
         'pending'
    from public.push_tokens t
   where coalesce(t.user_id, t.recipient_id) = uid
     and t.token like 'ExponentPushToken[%';
  return new;
exception when others then
  return new; -- push must never block creating a notification
end $$;
revoke all on function public.enqueue_push_for_notification() from public, anon, authenticated;

drop trigger if exists trg_enqueue_push on public.notifications;
create trigger trg_enqueue_push after insert on public.notifications
  for each row execute function public.enqueue_push_for_notification();

-- keep the queue small (500 MB DB): drop finished rows older than 14 days
create or replace function public.push_dispatch_prune() returns void language sql security definer set search_path = public as
$$ delete from public.push_dispatch where status in ('sent','failed') and created_at < now() - interval '14 days' $$;
revoke all on function public.push_dispatch_prune() from public, anon, authenticated;
