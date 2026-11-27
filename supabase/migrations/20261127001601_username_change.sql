-- Stream C: username editing with server-side validation, uniqueness, 14-day rate limit.
alter table public.profiles add column if not exists username_changed_at timestamptz;
create unique index if not exists profiles_username_lower_uq on public.profiles (lower(username));

create or replace function public.username_check(p_username text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u text := lower(btrim(coalesce(p_username,'')));
begin
  if u !~ '^[a-z0-9_.]{3,20}$' then return jsonb_build_object('ok', false, 'reason', 'format'); end if;
  if u ~ '^[._]|[._]$|\.\.' then return jsonb_build_object('ok', false, 'reason', 'format'); end if;
  if u in ('admin','administrator','wanas','support','help','root','system','moderator','official','null','undefined') then
    return jsonb_build_object('ok', false, 'reason', 'reserved'); end if;
  if exists (select 1 from profiles where lower(username) = u and id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000')) then
    return jsonb_build_object('ok', false, 'reason', 'taken'); end if;
  return jsonb_build_object('ok', true, 'username', u);
end $$;
grant execute on function public.username_check(text) to authenticated;

create or replace function public.profiles_username_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare chk jsonb; days_left int;
begin
  if new.username is not distinct from old.username then return new; end if;
  if auth.uid() is null then return new; -- service/admin
  end if;
  new.username := lower(btrim(new.username));
  chk := username_check(new.username);
  if not (chk->>'ok')::boolean then raise exception 'username_%', chk->>'reason' using errcode = 'P0001'; end if;
  if old.username_changed_at is not null and old.username_changed_at > now() - interval '14 days' then
    days_left := ceil(extract(epoch from (old.username_changed_at + interval '14 days' - now())) / 86400)::int;
    raise exception 'username_rate_limited:%', days_left using errcode = 'P0001';
  end if;
  new.username_changed_at := now();
  return new;
end $$;
drop trigger if exists trg_profiles_username_guard on public.profiles;
create trigger trg_profiles_username_guard before update of username on public.profiles
  for each row execute function public.profiles_username_guard();
