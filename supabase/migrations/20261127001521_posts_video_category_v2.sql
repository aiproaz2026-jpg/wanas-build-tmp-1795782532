-- Final category set; every video has one ('other' fallback). Non-video posts keep NULL.
alter table public.posts drop constraint if exists posts_category_chk;
update public.posts set category = 'other' where category is not null and category not in ('religious','funny','cooking','culture','sports','arts','drawing','other');
alter table public.posts add constraint posts_category_chk
  check (category is null or category in ('religious','funny','cooking','culture','sports','arts','drawing','other')) not valid;
create or replace function private.posts_default_category() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.media_type = 'video' and new.category is null then new.category := 'other'; end if;
  return new;
end $$;
drop trigger if exists posts_default_category on public.posts;
create trigger posts_default_category before insert or update of media_type, category on public.posts
  for each row execute function private.posts_default_category();
update public.posts set category = 'other' where media_type = 'video' and category is null;
