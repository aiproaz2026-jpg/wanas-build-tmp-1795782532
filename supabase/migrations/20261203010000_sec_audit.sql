-- W1 security backend (sec-backend). Idempotent. Apply BEFORE deploying the edge functions in this patch.
-- Order: this migration first (cron starts sending the worker secret, old function ignores it), then deploy functions.

-- ============ 1. Rate-limit primitive (service_role only; edge functions call it) ============
create table if not exists public.sec_rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits int not null default 0
);
alter table public.sec_rate_limits enable row level security;
revoke all on public.sec_rate_limits from anon, authenticated;

create or replace function public.sec_rate_hit(p_key text, p_max int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare h int;
begin
  insert into public.sec_rate_limits as r (key, window_start, hits) values (left(p_key, 200), now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into h;
  return h <= p_max;
end $$;
revoke all on function public.sec_rate_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.sec_rate_hit(text, int, int) to service_role;

create or replace function public.sec_rate_prune() returns void language sql security definer set search_path = '' as $$
  delete from public.sec_rate_limits where window_start < now() - interval '1 day';
$$;
revoke all on function public.sec_rate_prune() from public, anon, authenticated;
do $wanas$
declare j bigint;
begin
  for j in select jobid from cron.job where jobname = 'wanas-sec-prune' loop perform cron.unschedule(j); end loop;
  perform cron.schedule('wanas-sec-prune', '17 * * * *', 'select public.sec_rate_prune();');
exception when others then raise notice 'sec-prune cron skipped: %', sqlerrm;
end $wanas$;

-- ============ 2. ai-job-worker cron now sends the existing drain secret (vault: wanas_push_drain_secret) ============
create extension if not exists pg_net;
do $wanas$
declare j bigint;
begin
  for j in select jobid from cron.job where jobname = 'wanas-ai-jobs' loop perform cron.unschedule(j); end loop;
  perform cron.schedule('wanas-ai-jobs', '* * * * *', $job$
    select net.http_post(
      url := 'https://jsahypfghttityckdkpu.supabase.co/functions/v1/ai-job-worker',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'wanas_push_drain_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    )
    where exists (select 1 from public.ai_jobs where status in ('queued','running'));
  $job$);
end $wanas$;

-- ============ 3. Profiles: block self-service privilege columns ============
-- Direct client writes run as role authenticated/anon. SECURITY DEFINER RPCs and triggers run as the owner and pass.
create or replace function public.sec_profiles_guard() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare k text; o jsonb; n jsonb;
  prot text[] := array['is_verified','verification_tone','is_admin','is_owner','is_banned','banned','verified_at','verified_by','founding_seq'];
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    -- a client can never create a pre-verified profile; keys that are not columns are ignored
    new := jsonb_populate_record(new, jsonb_build_object('is_verified', false, 'verification_tone', null));
    return new;
  end if;
  n := to_jsonb(new); o := to_jsonb(old);
  foreach k in array prot loop
    if n ? k and (n -> k) is distinct from (o -> k) then
      raise exception 'protected_column:%', k using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists trg_sec_profiles_guard on public.profiles;
create trigger trg_sec_profiles_guard before insert or update on public.profiles
  for each row execute function public.sec_profiles_guard();

-- ============ 4. chat-media: public URLs keep working, anonymous listing/enumeration goes away ============
drop policy if exists "chat_media_public_read" on storage.objects;
create policy "chat_media_public_read" on storage.objects
  for select to authenticated using (bucket_id = 'chat-media');

-- ============ 5. client_error_reports (anon insert): global throttle + size cap ============
create index if not exists client_error_reports_created_idx on public.client_error_reports (created_at desc);
create or replace function public.sec_error_report_throttle() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if (select count(*) from public.client_error_reports where created_at > now() - interval '1 minute') >= 60 then
      return null; -- drop silently, the client never needs to know
    end if;
    if pg_column_size(new.extra) > 8000 then new.extra := '{}'::jsonb; end if;
    new.message := left(new.message, 4000);
    new.stack := left(new.stack, 8000);
  end if;
  return new;
end $$;
drop trigger if exists trg_sec_error_report_throttle on public.client_error_reports;
create trigger trg_sec_error_report_throttle before insert on public.client_error_reports
  for each row execute function public.sec_error_report_throttle();

-- ============ 6. Least privilege for anon (no pre-login screen calls an RPC or reads a table except app_config) ============
-- 6a. functions in public: PUBLIC and anon lose EXECUTE; authenticated/service_role keep whatever they effectively had.
do $wanas$
declare f record; a boolean; s boolean; ah boolean;
begin
  for f in
    select p.oid, p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind in ('f','p')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    a := has_function_privilege('authenticated', f.oid, 'execute');
    s := has_function_privilege('service_role', f.oid, 'execute');
    ah := coalesce((select has_function_privilege('supabase_auth_admin', f.oid, 'execute') from pg_roles where rolname = 'supabase_auth_admin'), false);
    execute format('revoke all on function %s from public, anon', f.sig);
    if a then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if s then execute format('grant execute on function %s to service_role', f.sig); end if;
    if ah then execute format('grant execute on function %s to supabase_auth_admin', f.sig); end if;
  end loop;
end $wanas$;
-- 6b. trigger functions are never called through the API
do $wanas$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prorettype = 'pg_catalog.trigger'::regtype
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $wanas$;
-- 6c. future functions default to no PUBLIC/anon execute
do $wanas$ begin
  alter default privileges in schema public revoke execute on functions from public, anon;
exception when others then raise notice 'default privileges skipped: %', sqlerrm;
end $wanas$;
-- 6d. tables: anon only needs app_config (update gate) and client_error_reports insert (crash reports)
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant select on public.app_config to anon;
grant insert on public.client_error_reports to anon;
