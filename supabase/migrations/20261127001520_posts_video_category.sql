-- Video category on posts (videos are posts with media_type='video'). Additive, nullable; NULL = uncategorized (old rows).
alter table public.posts add column if not exists category text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'posts_category_chk') then
    alter table public.posts add constraint posts_category_chk
      check (category is null or category in ('funny','cooking','culture','sports','other')) not valid;
  end if;
end $$;
create index if not exists posts_video_category_idx on public.posts (category, created_at desc) where media_type = 'video' and deleted_at is null;
