-- Hosts cannot insert notifications for other users directly (RLS), so the "went live / scheduled" alert to followers silently failed.
create or replace function public.notify_room_followers(p_room uuid, p_kind text default 'live') returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.majlis_rooms; n integer := 0;
begin
  select * into r from public.majlis_rooms where id = p_room;
  if not found or r.host_id <> auth.uid() then raise exception 'host only' using errcode = '42501'; end if;
  if p_kind not in ('live','council') then raise exception 'bad kind' using errcode = '22023'; end if;
  if coalesce(r.visibility,'public') = 'private' then return 0; end if;
  if exists (select 1 from public.notifications where actor_id = r.host_id and kind = p_kind and (payload->>'council_id') = p_room::text) then return 0; end if;
  insert into public.notifications(recipient_id, actor_id, kind, payload)
    select f.follower_id, r.host_id, p_kind,
           jsonb_build_object('council_id', r.id, 'title', left(r.title, 80)) || case when p_kind = 'council' and r.scheduled_at is not null then jsonb_build_object('at', r.scheduled_at) else '{}'::jsonb end
      from public.follows f where f.followed_id = r.host_id limit 300;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.notify_room_followers(uuid, text) from public, anon;
grant execute on function public.notify_room_followers(uuid, text) to authenticated, service_role;
