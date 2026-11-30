alter table public.posts add column if not exists views_count integer not null default 0;
update public.posts p set views_count = coalesce((select sum(v.views) from public.post_views v where v.post_id = p.id),0);
create or replace function private.bump_post_views() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set views_count = views_count + 1 where id = new.post_id;
  elsif new.views > old.views then
    update public.posts set views_count = views_count + (new.views - old.views) where id = new.post_id;
  end if;
  return null;
end $$;
drop trigger if exists trg_bump_post_views on public.post_views;
create trigger trg_bump_post_views after insert or update on public.post_views for each row execute function private.bump_post_views();
