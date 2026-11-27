-- Multi-provider storage: bytes used per external provider (free quota guard). Service role only.
create table if not exists public.storage_usage (
  provider text primary key,
  bytes bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.storage_usage enable row level security;
revoke all on public.storage_usage from anon, authenticated;
create or replace function public.storage_usage_add(p text, b bigint) returns bigint
language sql security definer set search_path = public as $$
  insert into public.storage_usage(provider, bytes) values (p, greatest(b,0))
  on conflict (provider) do update set bytes = public.storage_usage.bytes + greatest(b,0), updated_at = now()
  returning bytes;
$$;
revoke all on function public.storage_usage_add(text, bigint) from public, anon, authenticated;
grant execute on function public.storage_usage_add(text, bigint) to service_role;
