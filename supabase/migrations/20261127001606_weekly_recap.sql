-- Stream C: "ملخص أسبوعك" (reactions = on posts published this week; post_reactions has no timestamp): counts for the last 7 days + per-user on/off.
create table if not exists public.weekly_recap_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.weekly_recap_prefs enable row level security;
drop policy if exists wrp_own on public.weekly_recap_prefs;
create policy wrp_own on public.weekly_recap_prefs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.weekly_recap() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid(); since timestamptz := now() - interval '7 days'; en boolean; r jsonb;
begin
  if u is null then return null; end if;
  select coalesce((select enabled from weekly_recap_prefs where user_id = u), true) into en;
  if not en then return jsonb_build_object('enabled', false); end if;
  select jsonb_build_object(
    'enabled', true,
    'posts', (select count(*) from posts where author_id = u and deleted_at is null and created_at >= since),
    'reactions', (select count(*) from post_reactions pr join posts p on p.id = pr.post_id where p.author_id = u and p.created_at >= since and pr.user_id <> u),
    'comments', (select count(*) from comments c join posts p on p.id = c.post_id where p.author_id = u and c.created_at >= since and c.author_id <> u),
    'visits', (select count(*) from profile_visits where profile_id = u and visited_at >= since),
    'views', (select coalesce(sum(v.views),0) from post_views v join posts p on p.id = v.post_id where p.author_id = u and v.last_at >= since)
  ) into r;
  return r;
end $$;
grant execute on function public.weekly_recap() to authenticated;

create or replace function public.set_weekly_recap(p_enabled boolean) returns void
language sql security definer set search_path = public as $$
  insert into weekly_recap_prefs(user_id, enabled) values (auth.uid(), p_enabled)
  on conflict (user_id) do update set enabled = excluded.enabled, updated_at = now();
$$;
grant execute on function public.set_weekly_recap(boolean) to authenticated;
