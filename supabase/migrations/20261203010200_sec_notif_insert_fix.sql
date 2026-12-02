-- Restore a PERMISSIVE insert path for notifications after notif_insert_auth was dropped.
-- notif_insert_guard is RESTRICTIVE: with no permissive policy every client insert is denied.
-- System-only kinds (moderation/founding_verify/morning/ai_done) are reserved: they come from
-- service-role edge functions or from an admin client, never from a normal user's actor_id.
drop policy if exists notif_insert_actor_self on public.notifications;
create policy notif_insert_actor_self on public.notifications for insert to authenticated
  with check (
    (actor_id = auth.uid() and coalesce(kind, '') not in ('moderation', 'founding_verify', 'morning', 'ai_done'))
    or (actor_id is null and public.is_owner_admin(auth.uid()))
  );
