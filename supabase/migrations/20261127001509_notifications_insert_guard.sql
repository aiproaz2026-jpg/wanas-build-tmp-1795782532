-- no spoofed actors, no notifying people who blocked you (or whom you blocked)
drop policy if exists notif_insert_guard on public.notifications;
create policy notif_insert_guard on public.notifications as restrictive for insert to authenticated
  with check ((actor_id is null or actor_id = auth.uid())
    and not exists (select 1 from public.blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = recipient_id)
         or (b.blocker_id = recipient_id and b.blocked_id = auth.uid())));
