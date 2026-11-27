-- Stream B: council/voice roles. Host/moderator can manage other members (promote/demote/kick);
-- a normal member can never raise their own role (previously anyone could set role='host' on themselves).
drop policy if exists majlis_members_upd on public.majlis_members;
create policy majlis_members_upd on public.majlis_members for update to authenticated
  using (user_id = auth.uid() or private.is_room_staff(room_id, auth.uid()))
  with check (user_id = auth.uid() or private.is_room_staff(room_id, auth.uid()));

create or replace function private.majlis_member_role_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare staff boolean; is_host boolean;
begin
  if auth.uid() is null then return new; end if;  -- service role / SQL console
  if tg_op = 'INSERT' then
    select exists (select 1 from public.majlis_rooms r where r.id = new.room_id and r.host_id = auth.uid()) into is_host;
    if new.role is distinct from 'listener' and not (is_host and new.role = 'host') then
      new.role := 'listener';
    end if;
    return new;
  end if;
  if new.banned_by is distinct from old.banned_by and not private.is_room_staff(new.room_id, auth.uid()) then
    raise exception 'only staff can ban' using errcode = '42501';
  end if;
  if new.role is distinct from old.role then
    staff := private.is_room_staff(new.room_id, auth.uid());
    if not staff and new.role <> 'listener' then
      raise exception 'not allowed to change role' using errcode = '42501';
    end if;
    -- only the host may appoint/remove moderators; nobody can touch the host row
    if old.role = 'host' or new.role = 'host' then raise exception 'host role is fixed' using errcode = '42501'; end if;
    if (new.role = 'moderator' or old.role = 'moderator')
       and not exists (select 1 from public.majlis_rooms r where r.id = new.room_id and r.host_id = auth.uid())
       and new.user_id <> auth.uid() then
      raise exception 'only the host manages moderators' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists majlis_member_role_guard on public.majlis_members;
create trigger majlis_member_role_guard before insert or update on public.majlis_members
  for each row execute function private.majlis_member_role_guard();
