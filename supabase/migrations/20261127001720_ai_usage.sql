-- Stream D: per-user daily AI quota (idempotent). Service role only.
create table if not exists public.ai_usage (
  user_id uuid not null,
  day date not null default (now() at time zone 'utc')::date,
  kind text not null,
  count integer not null default 0,
  primary key (user_id, day, kind)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

-- returns the new count after increment; caller compares against its cap
create or replace function public.ai_usage_bump(p_user uuid, p_kind text) returns integer
language plpgsql security definer set search_path = public as $$
declare c integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'service_role_required' using errcode='42501'; end if;
  insert into public.ai_usage (user_id, day, kind, count) values (p_user, (now() at time zone 'utc')::date, p_kind, 1)
  on conflict (user_id, day, kind) do update set count = public.ai_usage.count + 1
  returning count into c;
  return c;
end $$;
revoke all on function public.ai_usage_bump(uuid, text) from public, anon, authenticated;
grant execute on function public.ai_usage_bump(uuid, text) to service_role;

create or replace function public.ai_usage_prune() returns void language sql security definer set search_path = public as
$$ delete from public.ai_usage where day < (now() at time zone 'utc')::date - 7 $$;
revoke all on function public.ai_usage_prune() from public, anon, authenticated;
