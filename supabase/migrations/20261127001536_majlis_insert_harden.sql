-- HELD with 1517 until final. Self-insert into majlis_members: listener only in non-private rooms,
-- host only for the room's own host. Private/invited joins go through join_room (security definer).
create or replace function private.m_can_self_insert(p_room uuid, p_role text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.majlis_rooms r
    where r.id = p_room
      and ((p_role = 'host' and r.host_id = auth.uid())
        or (p_role = 'listener' and coalesce(r.visibility,'public') <> 'private'))
  )
$$;
drop policy if exists majlis_members_ins on public.majlis_members;
create policy majlis_members_ins on public.majlis_members for insert to authenticated
with check (user_id = auth.uid() and private.m_can_self_insert(room_id, role));
