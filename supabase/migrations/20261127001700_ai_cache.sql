-- Stream D: cache for Gemini translate results (free-tier quota saver). Idempotent.
create table if not exists public.ai_cache (
  key text primary key,
  kind text not null default 'translate',
  value text not null,
  created_at timestamptz not null default now(),
  hits int not null default 0
);
alter table public.ai_cache enable row level security;
-- no policies: only the service role (edge functions) reads/writes it.
create index if not exists ai_cache_created_idx on public.ai_cache (created_at);
-- keep it small (500 MB DB limit): drop entries older than 30 days.
create or replace function public.ai_cache_prune() returns void language sql security definer set search_path = public as
$$ delete from public.ai_cache where created_at < now() - interval '30 days' $$;
revoke all on function public.ai_cache_prune() from public, anon, authenticated;
-- owner-only privacy: nobody but the service role can touch the cache (not even own rows, there are none).
revoke all on public.ai_cache from anon, authenticated;
