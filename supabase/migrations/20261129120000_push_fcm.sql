-- Native FCM tokens ("fcm:<token>") are queued by the same notifications trigger as Expo tokens.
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
         jsonb_build_object('notification_id', new.id, 'kind', new.kind, 'post_id', new.post_id,
                            'chat_id', new.payload->>'chat_id'),
         'pending'
    from public.push_tokens t
   where coalesce(t.user_id, t.recipient_id) = uid
     and (t.token like 'ExponentPushToken[%' or t.token like 'fcm:%');
  return new;
exception when others then
  return new; -- push must never block creating a notification
end $$;
revoke all on function public.enqueue_push_for_notification() from public, anon, authenticated;
