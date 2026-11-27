-- reminders also reach invitees
create or replace function public.send_majlis_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; total integer := 0; n integer;
begin
  for r in select id, host_id, title, scheduled_at, visibility from public.majlis_rooms
     where status='scheduled' and scheduled_at is not null and reminded_at is null and reminder_minutes is not null and ended_at is null
       and scheduled_at - make_interval(mins => reminder_minutes) <= now() and scheduled_at > now() - interval '1 hour' limit 50
  loop
    insert into public.notifications (recipient_id, actor_id, kind, payload)
    select x.uid, r.host_id, 'council', jsonb_build_object('council_id', r.id, 'title', left(r.title, 80), 'at', r.scheduled_at, 'reminder', true)
      from (select f.follower_id as uid from public.follows f where f.followed_id = r.host_id and coalesce(r.visibility,'public') <> 'private'
            union select i.user_id from public.majlis_invites i where i.room_id = r.id limit 300) x;
    get diagnostics n = row_count; total := total + n;
    update public.majlis_rooms set reminded_at = now() where id = r.id;
  end loop;
  return total;
end $$;
