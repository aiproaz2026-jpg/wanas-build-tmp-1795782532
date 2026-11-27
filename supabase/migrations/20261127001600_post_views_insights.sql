-- Stream C: video/post views + insights (views, reach, reactions) and owner cover change helper.
create table if not exists public.post_views (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  views int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (post_id, viewer_id)
);
create index if not exists post_views_post_idx on public.post_views(post_id);
alter table public.post_views enable row level security;
drop policy if exists post_views_none on public.post_views;
create policy post_views_none on public.post_views for select using (false);

create or replace function public.record_post_view(p_post uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into post_views(post_id, viewer_id) values (p_post, auth.uid())
  on conflict (post_id, viewer_id) do update set views = post_views.views + 1, last_at = now();
end $$;
grant execute on function public.record_post_view(uuid) to authenticated;

create or replace function public.get_post_insights(p_post uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_author uuid; r jsonb;
begin
  select author_id into v_author from posts where id = p_post;
  if v_author is null or v_author <> auth.uid() then raise exception 'not allowed'; end if;
  select jsonb_build_object(
    'views', coalesce((select sum(views) from post_views where post_id = p_post), 0),
    'reach', (select count(*) from post_views where post_id = p_post),
    'reactions', (select count(*) from post_reactions where post_id = p_post),
    'reactions_by', coalesce((select jsonb_object_agg(reaction, n) from (select reaction, count(*) n from post_reactions where post_id = p_post group by reaction) x), '{}'::jsonb),
    'comments', (select count(*) from comments where post_id = p_post),
    'shares', (select count(*) from shares where post_id = p_post),
    'saves', (select count(*) from saves where post_id = p_post)
  ) into r;
  return r;
end $$;
grant execute on function public.get_post_insights(uuid) to authenticated;
