-- 1) تذكير الجلسات المجدولة: مهمة pg_cron كل دقيقة بتبعت إشعار لمتابعي المضيف
alter table public.majlis_rooms add column if not exists reminded_at timestamptz;

create or replace function public.send_majlis_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  total integer := 0;
begin
  for r in
    select id, host_id, title, scheduled_at
      from public.majlis_rooms
     where status = 'scheduled'
       and scheduled_at is not null
       and reminded_at is null
       and reminder_minutes is not null
       and ended_at is null
       and scheduled_at - make_interval(mins => reminder_minutes) <= now()
       and scheduled_at > now() - interval '1 hour'
     limit 50
  loop
    insert into public.notifications (recipient_id, actor_id, kind, payload)
    select f.follower_id, r.host_id, 'council',
           jsonb_build_object('council_id', r.id, 'title', left(r.title, 80), 'at', r.scheduled_at, 'reminder', true)
      from public.follows f
     where f.followed_id = r.host_id
     limit 300;
    get diagnostics total = row_count;
    update public.majlis_rooms set reminded_at = now() where id = r.id;
  end loop;
  return total;
end;
$$;
revoke all on function public.send_majlis_reminders() from public, anon, authenticated;

do $wanas$
declare j bigint;
begin
  select jobid into j from cron.job where jobname = 'wanas-majlis-reminders' limit 1;
  if j is not null then perform cron.unschedule(j); end if;
  perform cron.schedule('wanas-majlis-reminders', '* * * * *', $job$ select public.send_majlis_reminders(); $job$);
end
$wanas$;

-- 2) تفضيلات المنشور: مهتم / غير مهتم / كتم / إشعارات المنشور
create table if not exists public.post_prefs (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  kind text not null check (kind in ('interested','not_interested','muted','notify')),
  created_at timestamptz not null default now(),
  primary key (user_id, post_id, kind)
);
alter table public.post_prefs enable row level security;
drop policy if exists post_prefs_own on public.post_prefs;
create policy post_prefs_own on public.post_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.post_prefs to authenticated;
