-- Private council rooms: only host and current members can read the room, its members and its messages.
create or replace function private.can_read_room(p_room uuid) returns boolean
 language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.majlis_rooms r where r.id = p_room and (
      coalesce(r.visibility,'public') <> 'private'
      or r.host_id = auth.uid()
      or exists (select 1 from public.majlis_members m where m.room_id = r.id and m.user_id = auth.uid() and m.left_at is null)));
$$;
drop policy if exists majlis_rooms_private_read on public.majlis_rooms;
create policy majlis_rooms_private_read on public.majlis_rooms as restrictive for select to authenticated using (host_id = auth.uid() or private.can_read_room(id));
drop policy if exists majlis_members_private_read on public.majlis_members;
create policy majlis_members_private_read on public.majlis_members as restrictive for select to authenticated using (user_id = auth.uid() or private.can_read_room(room_id));
drop policy if exists majlis_messages_private_read on public.majlis_messages;
create policy majlis_messages_private_read on public.majlis_messages as restrictive for select to authenticated using (sender_id = auth.uid() or private.can_read_room(room_id));
