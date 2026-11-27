-- reminder_minutes is text on the live DB: make_interval(mins => text) failed every minute (cron job was silently broken).
CREATE OR REPLACE FUNCTION public.send_majlis_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; total integer := 0; n integer;
begin
  for r in select id, host_id, title, scheduled_at, visibility from public.majlis_rooms
     where status='scheduled' and scheduled_at is not null and reminded_at is null and reminder_minutes is not null and ended_at is null
       and scheduled_at - make_interval(mins => case when reminder_minutes::text ~ '^[0-9]{1,4}$' then reminder_minutes::text::int else 0 end) <= now() and scheduled_at > now() - interval '1 hour' limit 50
  loop
    insert into public.notifications (recipient_id, actor_id, kind, payload)
    select x.uid, r.host_id, 'council', jsonb_build_object('council_id', r.id, 'title', left(r.title, 80), 'at', r.scheduled_at, 'reminder', true)
      from (select f.follower_id as uid from public.follows f where f.followed_id = r.host_id and coalesce(r.visibility,'public') <> 'private'
            union select i.user_id from public.majlis_invites i where i.room_id = r.id limit 300) x;
    get diagnostics n = row_count; total := total + n;
    update public.majlis_rooms set reminded_at = now() where id = r.id;
  end loop;
  return total;
end $function$;
