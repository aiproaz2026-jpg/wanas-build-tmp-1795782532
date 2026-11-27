-- Scheduled publishing for posts and stories. publish_at is UTC (timestamptz); tz is the IANA zone the user picked (display only).
-- pg_cron publishes due items every minute. Lives (majlis rooms) already carry scheduled_at in UTC.
create table if not exists public.scheduled_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null check (kind in ('post','story')),
  payload jsonb not null default '{}'::jsonb,
  publish_at timestamptz not null,
  tz text not null default 'UTC',
  status text not null default 'pending' check (status in ('pending','published','failed','canceled')),
  result_id uuid,
  error text,
  created_at timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists scheduled_items_due_idx on public.scheduled_items(publish_at) where status = 'pending';
create index if not exists scheduled_items_user_idx on public.scheduled_items(user_id, publish_at desc);
alter table public.scheduled_items enable row level security;
drop policy if exists si_read on public.scheduled_items;
create policy si_read on public.scheduled_items for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.scheduled_items from anon, authenticated;

create or replace function public.schedule_item(p_kind text, p_payload jsonb, p_publish_at timestamptz, p_tz text default 'UTC') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); id uuid; tzok boolean;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  if p_kind not in ('post','story') then raise exception 'bad kind' using errcode = '22023'; end if;
  if p_publish_at < now() + interval '1 minute' then raise exception 'time must be in the future' using errcode = '22023'; end if;
  if p_publish_at > now() + interval '1 year' then raise exception 'too far' using errcode = '22023'; end if;
  select exists (select 1 from pg_timezone_names where name = p_tz) into tzok;
  if not tzok then raise exception 'bad timezone' using errcode = '22023'; end if;
  if p_kind = 'story' and coalesce(p_payload->>'media_url','') = '' then raise exception 'story needs media' using errcode = '22023'; end if;
  if p_kind = 'post' and coalesce(btrim(p_payload->>'body'),'') = '' and coalesce(p_payload->>'media_url','') = '' then raise exception 'empty post' using errcode = '22023'; end if;
  if (select count(*) from public.scheduled_items where user_id = me and status = 'pending') >= 50 then raise exception 'too many scheduled items' using errcode = '42501'; end if;
  insert into public.scheduled_items(user_id, kind, payload, publish_at, tz) values (me, p_kind, p_payload, p_publish_at, p_tz) returning scheduled_items.id into id;
  return jsonb_build_object('ok', true, 'id', id);
end $$;

create or replace function public.cancel_scheduled(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.scheduled_items set status = 'canceled' where id = p_id and user_id = auth.uid() and status = 'pending';
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.publish_due_items() returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.scheduled_items; rid uuid; n integer := 0;
begin
  for r in select * from public.scheduled_items where status = 'pending' and publish_at <= now() order by publish_at limit 50 for update skip locked loop
    begin
      if private.is_banned(r.user_id) then raise exception 'account banned'; end if;
      if r.kind = 'post' then
        insert into public.posts(author_id, user_id, body, media_url, media_type, audience, category, music, allow_comments, mentions)
        values (r.user_id, r.user_id, r.payload->>'body', r.payload->>'media_url', r.payload->>'media_type',
                coalesce(r.payload->>'audience','public'), r.payload->>'category', r.payload->'music',
                coalesce((r.payload->>'allow_comments')::boolean, true), r.payload->'mentions')
        returning id into rid;
      else
        insert into public.public_stories(user_id, media_url, media_type, caption, allow_comments)
        values (r.user_id, r.payload->>'media_url', 'video', r.payload->>'caption', coalesce((r.payload->>'allow_comments')::boolean, true))
        returning id into rid;
      end if;
      update public.scheduled_items set status = 'published', result_id = rid, published_at = now() where id = r.id;
      insert into public.notifications(recipient_id, actor_id, kind, payload)
        values (r.user_id, null, 'moderation', jsonb_build_object('title','اتنشر المجدول','body', case when r.kind='post' then 'منشورك المجدول اتنشر.' else 'ستوري المجدولة اتنشرت.' end));
      n := n + 1;
    exception when others then
      update public.scheduled_items set status = 'failed', error = left(sqlerrm, 200) where id = r.id;
    end;
  end loop;
  return n;
end $$;
revoke all on function public.publish_due_items() from public, anon, authenticated;
grant execute on function public.publish_due_items() to service_role;
revoke all on function public.schedule_item(text,jsonb,timestamptz,text), public.cancel_scheduled(uuid) from public, anon;
grant execute on function public.schedule_item(text,jsonb,timestamptz,text), public.cancel_scheduled(uuid) to authenticated, service_role;
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'wanas-publish-scheduled') then
    perform cron.schedule('wanas-publish-scheduled', '* * * * *', 'select public.publish_due_items();');
  end if;
end $$;
