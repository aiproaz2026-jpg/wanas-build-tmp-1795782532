
-- 2026-11-11: بصمة الصوت + خصوصية الحقول
alter table public.profiles add column if not exists voice_path text;
alter table public.profiles add column if not exists field_privacy jsonb not null default '{}'::jsonb;
create table if not exists public.app_config (key text primary key, value jsonb not null);
alter table public.app_config enable row level security;
drop policy if exists app_config_read on public.app_config;
create policy app_config_read on public.app_config for select using (true);
insert into public.app_config (key, value) values
  ('withdraw_min_egp', '200'), ('min_app_version', '"1.0.0"'), ('update_url', '""')
on conflict (key) do nothing;

create table if not exists public.withdraw_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric not null check (amount > 0),
  method text,
  details text,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);
alter table public.withdraw_requests enable row level security;
drop policy if exists wr_select_own on public.withdraw_requests;
create policy wr_select_own on public.withdraw_requests for select using (auth.uid() = user_id);
drop policy if exists wr_insert_own on public.withdraw_requests;
create policy wr_insert_own on public.withdraw_requests for insert with check (auth.uid() = user_id and status = 'pending');
insert into public.app_config (key, value) values ('story_retention_days', '7') on conflict (key) do nothing;

do $wanas$
declare j bigint;
begin
  select jobid into j from cron.job where jobname = 'wanas-purge-media' limit 1;
  if j is not null then perform cron.unschedule(j); end if;
  perform cron.schedule('wanas-purge-media', '0 3 * * *', $job$
    select net.http_post(
      url := 'https://jsahypfghttityckdkpu.supabase.co/functions/v1/purge-media',
      headers := jsonb_build_object('Content-Type','application/json',
        'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'wanas_push_drain_secret')),
      body := '{}'::jsonb, timeout_milliseconds := 20000);
  $job$);
end
$wanas$;
-- 1) حالة المستخدم المتزامنة بين الأجهزة (تفضيلات الإشعارات، تخصيص المحادثات)
create table if not exists public.user_state (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.user_state enable row level security;
drop policy if exists user_state_own on public.user_state;
create policy user_state_own on public.user_state for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 2) السحب: التحقق كله على السيرفر (الحد الأدنى + الرصيد المتاح + طلب واحد معلّق)
drop policy if exists wr_insert_own on public.withdraw_requests;

create or replace function public.withdraw_available()
returns numeric language sql security definer set search_path = '' stable as $$
  select coalesce((select sum(amount) from public.creator_earnings where creator_id = auth.uid()), 0)
       - coalesce((select sum(amount) from public.withdraw_requests where user_id = auth.uid() and status <> 'rejected'), 0);
$$;
grant execute on function public.withdraw_available() to authenticated;

create or replace function public.request_withdrawal(p_details text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); avail numeric; minv numeric; rid uuid;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if length(coalesce(trim(p_details), '')) < 5 then raise exception 'details_required'; end if;
  perform pg_advisory_xact_lock(hashtext('wd:' || uid::text));
  if exists (select 1 from public.withdraw_requests where user_id = uid and status = 'pending') then raise exception 'pending_exists'; end if;
  select coalesce((select (value #>> '{}')::numeric from public.app_config where key = 'withdraw_min_egp'), 200) into minv;
  avail := public.withdraw_available();
  if avail < minv then raise exception 'below_minimum'; end if;
  insert into public.withdraw_requests (user_id, amount, details) values (uid, avail, left(p_details, 300)) returning id into rid;
  return rid;
end $$;
grant execute on function public.request_withdrawal(text) to authenticated;

-- 3) خصوصية الحقول على مستوى قاعدة البيانات: المدينة/الشغل/الرابط في جدول خاص، والقراءة عبر دالة بتحترم الإعداد
create table if not exists public.profile_private (
  user_id uuid primary key references auth.users(id) on delete cascade,
  city text, work text, link_url text,
  privacy jsonb not null default '{}'::jsonb
);
alter table public.profile_private enable row level security;
drop policy if exists pp_own on public.profile_private;
create policy pp_own on public.profile_private for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- نقل البيانات الحالية ثم تفريغها من profiles (كانت مقروءة للجميع)
do $m$
begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='field_privacy') then
    insert into public.profile_private (user_id, city, work, link_url, privacy)
      select id, city, work, link_url, coalesce(field_privacy, '{}'::jsonb) from public.profiles
      where city is not null or work is not null or link_url is not null or field_privacy <> '{}'::jsonb
    on conflict (user_id) do nothing;
  else
    insert into public.profile_private (user_id, city, work, link_url)
      select id, city, work, link_url from public.profiles where city is not null or work is not null or link_url is not null
    on conflict (user_id) do nothing;
  end if;
  update public.profiles set city = null, work = null, link_url = null where city is not null or work is not null or link_url is not null;
end $m$;

create or replace function public.get_profile_private(p_uid uuid)
returns table (city text, work text, link_url text)
language sql security definer set search_path = '' stable as $$
  select
    case when public.pp_can(p_uid, pp.privacy ->> 'city') then pp.city end,
    case when public.pp_can(p_uid, pp.privacy ->> 'work') then pp.work end,
    case when public.pp_can(p_uid, pp.privacy ->> 'link_url') then pp.link_url end
  from public.profile_private pp where pp.user_id = p_uid;
$$;

create or replace function public.pp_can(p_owner uuid, p_vis text)
returns boolean language sql security definer set search_path = '' stable as $$
  select auth.uid() = p_owner
      or coalesce(p_vis, 'all') = 'all'
      or (p_vis = 'followers' and exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.followed_id = p_owner));
$$;
grant execute on function public.get_profile_private(uuid) to authenticated;
grant execute on function public.pp_can(uuid, text) to authenticated;
