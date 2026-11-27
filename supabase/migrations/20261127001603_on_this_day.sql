-- Stream C: "في مثل هذا اليوم": user's posts + stories from the same calendar day (Cairo time) in past years; per-user on/off.
create table if not exists public.on_this_day_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.on_this_day_prefs enable row level security;
drop policy if exists otd_own on public.on_this_day_prefs;
create policy otd_own on public.on_this_day_prefs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.on_this_day(p_limit int default 50) returns table(kind text, id uuid, body text, media_url text, media_type text, created_at timestamptz, years_ago int)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() u, (now() at time zone 'Africa/Cairo')::date d),
  allowed as (select coalesce((select enabled from on_this_day_prefs where user_id = auth.uid()), true) ok)
  select * from (
    select 'post'::text kind, p.id, p.body, p.media_url, p.media_type, p.created_at,
           (extract(year from me.d) - extract(year from (p.created_at at time zone 'Africa/Cairo')))::int yrs
    from posts p, me, allowed
    where allowed.ok and p.author_id = me.u and p.deleted_at is null
      and to_char(p.created_at at time zone 'Africa/Cairo','MM-DD') = to_char(me.d,'MM-DD')
      and (p.created_at at time zone 'Africa/Cairo')::date < me.d
    union all
    select 'story', s.id, s.caption, s.media_url, s.media_type, s.created_at,
           (extract(year from me.d) - extract(year from (s.created_at at time zone 'Africa/Cairo')))::int
    from stories s, me, allowed
    where allowed.ok and s.user_id = me.u and s.deleted_at is null
      and to_char(s.created_at at time zone 'Africa/Cairo','MM-DD') = to_char(me.d,'MM-DD')
      and (s.created_at at time zone 'Africa/Cairo')::date < me.d
  ) x order by created_at desc limit greatest(1, least(p_limit, 100));
$$;
grant execute on function public.on_this_day(int) to authenticated;

create or replace function public.set_on_this_day(p_enabled boolean) returns void
language sql security definer set search_path = public as $$
  insert into on_this_day_prefs(user_id, enabled) values (auth.uid(), p_enabled)
  on conflict (user_id) do update set enabled = excluded.enabled, updated_at = now();
$$;
grant execute on function public.set_on_this_day(boolean) to authenticated;
