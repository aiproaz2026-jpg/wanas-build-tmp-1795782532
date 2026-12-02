create or replace function private.majlis_post_pref_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare host uuid; v text; r text;
begin
  if auth.uid() is null then return new; end if;
  select host_id into host from public.majlis_rooms where id = new.room_id;
  if host is null or host = new.sender_id then return new; end if;
  v := coalesce(private.pref_text(host, 'majlis', 'whoCanPost', 'all'), 'all');
  r := private.m_role(new.room_id, new.sender_id);
  if v = 'owner' then raise exception 'post_owner_only' using errcode = '42501', hint = 'صاحب المجلس مقفل النشر عليه هو بس'; end if;
  if v = 'mods' and coalesce(r, '') not in ('host','moderator') then raise exception 'post_mods_only' using errcode = '42501', hint = 'النشر في المجلس للمشرفين بس'; end if;
  return new;
end $$;
drop trigger if exists majlis_post_pref_guard on public.majlis_messages;
create trigger majlis_post_pref_guard before insert on public.majlis_messages for each row execute function private.majlis_post_pref_guard();
