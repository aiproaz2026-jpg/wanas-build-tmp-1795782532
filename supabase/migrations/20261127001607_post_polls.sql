-- استطلاعات رأي على المنشورات (idempotent)
create table if not exists public.post_polls (
  post_id uuid primary key references public.posts(id) on delete cascade,
  options text[] not null check (array_length(options, 1) between 2 and 4),
  created_at timestamptz not null default now()
);
create table if not exists public.poll_votes (
  post_id uuid not null references public.post_polls(post_id) on delete cascade,
  user_id uuid not null,
  option_idx int not null check (option_idx between 0 and 3),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.post_polls enable row level security;
alter table public.poll_votes enable row level security;
drop policy if exists post_polls_select on public.post_polls;
create policy post_polls_select on public.post_polls for select to authenticated using (private.can_view_post(post_id));
drop policy if exists post_polls_insert on public.post_polls;
create policy post_polls_insert on public.post_polls for insert to authenticated
  with check (exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()));
-- الأصوات بتتقرا وتتكتب من خلال الدوال بس
create or replace function public.vote_poll(p_post uuid, p_option int)
returns void language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.uid() is null or not private.can_view_post(p_post) then raise exception 'not allowed'; end if;
  select array_length(options, 1) into n from public.post_polls where post_id = p_post;
  if n is null or p_option < 0 or p_option >= n then raise exception 'bad option'; end if;
  insert into public.poll_votes(post_id, user_id, option_idx) values (p_post, auth.uid(), p_option)
  on conflict (post_id, user_id) do update set option_idx = excluded.option_idx;
end $$;
create or replace function public.get_poll(p_post uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if auth.uid() is null or not private.can_view_post(p_post) then return null; end if;
  select jsonb_build_object(
    'options', pp.options,
    'counts', (select coalesce(jsonb_agg(c order by i), '[]'::jsonb) from (
        select g.i, (select count(*) from public.poll_votes v where v.post_id = p_post and v.option_idx = g.i) c
        from generate_series(0, array_length(pp.options,1) - 1) g(i)) x),
    'mine', (select option_idx from public.poll_votes v where v.post_id = p_post and v.user_id = auth.uid()))
  into r from public.post_polls pp where pp.post_id = p_post;
  return r;
end $$;
revoke all on function public.vote_poll(uuid, int) from public, anon;
revoke all on function public.get_poll(uuid) from public, anon;
grant execute on function public.vote_poll(uuid, int) to authenticated;
grant execute on function public.get_poll(uuid) to authenticated;
