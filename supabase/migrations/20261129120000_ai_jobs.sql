-- Server-side AI jobs: the app inserts a job, the edge function ai-job-worker processes it (also from pg_cron every minute),
-- so the result lands in ai_chats + a notification even if the app is closed.
create table if not exists public.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  chat_id uuid not null references public.ai_chats(id) on delete cascade,
  kind text not null check (kind in ('chat','image','video')),
  prompt text,
  context jsonb not null default '[]'::jsonb,
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  provider_ref text,
  result jsonb,
  error text,
  attempts int not null default 0,
  notified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_jobs_user_created on public.ai_jobs (user_id, created_at desc);
create index if not exists ai_jobs_open on public.ai_jobs (created_at) where status in ('queued','running');
alter table public.ai_jobs enable row level security;
drop policy if exists ai_jobs_owner_select on public.ai_jobs;
drop policy if exists ai_jobs_owner_insert on public.ai_jobs;
create policy ai_jobs_owner_select on public.ai_jobs for select to authenticated using (user_id = auth.uid());
create policy ai_jobs_owner_insert on public.ai_jobs for insert to authenticated
  with check (user_id = auth.uid() and status = 'queued' and exists (select 1 from public.ai_chats c where c.id = chat_id and c.user_id = auth.uid()));
revoke update, delete on public.ai_jobs from anon, authenticated;

-- every minute: wake the worker (verify_jwt is off for it; it only processes existing queued/running rows)
create extension if not exists pg_net;
do $wanas$
declare j bigint;
begin
  for j in select jobid from cron.job where jobname = 'wanas-ai-jobs' loop
    perform cron.unschedule(j);
  end loop;
  perform cron.schedule('wanas-ai-jobs', '* * * * *', $job$
    select net.http_post(
      url := 'https://jsahypfghttityckdkpu.supabase.co/functions/v1/ai-job-worker',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    )
    where exists (select 1 from public.ai_jobs where status in ('queued','running'));
  $job$);
end;
$wanas$;
