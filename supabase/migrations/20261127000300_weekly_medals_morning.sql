-- WANAS — أوسمة الأسبوع + تنبيهات ونسة الصباح (كلها داخل القاعدة، مجانية)
-- آمن للتشغيل أكثر من مرة (idempotent).

-- 0) منع تكرار نفس الوسام لنفس المستخدم في نفس الأسبوع
create unique index if not exists medals_unique_week
  on public.medals (user_id, medal, week_start);

-- 1) منح أوسمة الأسبوع: نجم الأسبوع · المجلس الذهبي · الونيس
create or replace function public.wanas_award_weekly_medals()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws text := to_char(date_trunc('week', now()), 'YYYY-MM-DD');
  since timestamptz := date_trunc('week', now());
  uid uuid;
  awarded integer := 0;
begin
  -- ⭐ نجم الأسبوع: أكتر واحد نشر بوستات الأسبوع
  select p.author_id into uid
  from public.posts p
  where p.created_at >= since and p.deleted_at is null and p.author_id is not null
  group by p.author_id
  order by count(*) desc, max(p.created_at) desc
  limit 1;
  if uid is not null then
    insert into public.medals (user_id, medal, week_start)
    values (uid, 'star_of_week', ws)
    on conflict do nothing;
    awarded := awarded + 1;
  end if;

  -- 🏛 المجلس الذهبي: صاحب المجلس اللي جمع أكتر حضور الأسبوع
  select r.host_id into uid
  from public.majlis_rooms r
  join public.majlis_members m on m.room_id = r.id
  where r.created_at >= since
  group by r.host_id
  order by count(distinct m.user_id) desc
  limit 1;
  if uid is not null then
    insert into public.medals (user_id, medal, week_start)
    values (uid, 'golden_council', ws)
    on conflict do nothing;
    awarded := awarded + 1;
  end if;

  -- 🫂 الونيس: أكتر واحد كلّم ناس مختلفة في الخاص الأسبوع
  select d.sender_id into uid
  from public.direct_messages d
  where d.created_at >= since
  group by d.sender_id
  order by count(distinct d.recipient_id) desc
  limit 1;
  if uid is not null then
    insert into public.medals (user_id, medal, week_start)
    values (uid, 'friendly', ws)
    on conflict do nothing;
    awarded := awarded + 1;

    -- إشعار لصاحب الوسام (بيروح له Push من push-drain)
    insert into public.notifications (recipient_id, kind, payload)
    values (
      uid,
      'medal',
      jsonb_build_object('title', 'وسام الأسبوع وصل 🫂', 'body', 'انت الونيس بتاع الأسبوع ده — كلّمك ناس كتير.')
    );
  end if;

  return awarded;
end;
$$;

revoke all on function public.wanas_award_weekly_medals() from public;
grant execute on function public.wanas_award_weekly_medals() to service_role;

-- 2) تنبيهات ونسة الصباح: إشعار يومي للمستخدمين النشطين (آخر ١٤ يوم)
create or replace function public.wanas_morning_alerts()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  inserted integer := 0;
begin
  with active as (
    select distinct p.author_id as uid
    from public.posts p
    where p.created_at >= now() - interval '14 days' and p.author_id is not null
    union
    select distinct d.sender_id
    from public.direct_messages d
    where d.created_at >= now() - interval '14 days' and d.sender_id is not null
  ),
  fresh as (
    insert into public.notifications (recipient_id, kind, payload)
    select a.uid,
           'morning',
           jsonb_build_object(
             'title', 'ونسة الصباح ☀',
             'body', 'سؤال النهاردة مستنيك — قول رأيك في سطر واحد.'
           )
    from active a
    where not exists (
      select 1 from public.notifications n
      where n.recipient_id = a.uid
        and n.kind = 'morning'
        and n.created_at >= date_trunc('day', now())
    )
    returning 1
  )
  select count(*) into inserted from fresh;
  return inserted;
end;
$$;

revoke all on function public.wanas_morning_alerts() from public;
grant execute on function public.wanas_morning_alerts() to service_role;

-- 3) الجدولة: الأوسمة كل جمعة ٨ مساءً بتوقيت القاهرة، وتنبيهات الصباح كل يوم ٧ صباحًا
do $do$
begin
  if exists (select 1 from cron.job where jobname = 'wanas-weekly-medals') then
    perform cron.unschedule('wanas-weekly-medals');
  end if;
  perform cron.schedule('wanas-weekly-medals', '0 17 * * 5', $$select public.wanas_award_weekly_medals();$$);

  if exists (select 1 from cron.job where jobname = 'wanas-morning-alerts') then
    perform cron.unschedule('wanas-morning-alerts');
  end if;
  perform cron.schedule('wanas-morning-alerts', '0 5 * * *', $$select public.wanas_morning_alerts();$$);
end $do$;
