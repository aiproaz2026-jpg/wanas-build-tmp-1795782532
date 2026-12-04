-- عداد يومي دائم لكل مزوّد ذكاء اصطناعي (كوتا مجانية). service role بس.
create table if not exists public.ai_provider_usage (
  provider text not null,
  day date not null default (now() at time zone 'utc')::date,
  requests integer not null default 0,
  failures integer not null default 0,
  primary key (provider, day)
);
alter table public.ai_provider_usage enable row level security;
revoke all on public.ai_provider_usage from anon, authenticated;

create or replace function public.ai_provider_bump(p_provider text, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'service_role_required' using errcode='42501'; end if;
  insert into public.ai_provider_usage (provider, day, requests, failures) values (p_provider, (now() at time zone 'utc')::date, 1, case when p_ok then 0 else 1 end)
  on conflict (provider, day) do update set requests = public.ai_provider_usage.requests + 1, failures = public.ai_provider_usage.failures + case when p_ok then 0 else 1 end;
end $$;
revoke all on function public.ai_provider_bump(text, boolean) from public, anon, authenticated;
grant execute on function public.ai_provider_bump(text, boolean) to service_role;
