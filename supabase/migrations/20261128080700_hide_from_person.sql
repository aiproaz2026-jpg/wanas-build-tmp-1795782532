-- "خليه عندي بس ميشوفش منشوراتي واستوريهاتي": إخفاء لكل شخص على حدة. مفيش إشعار للشخص، وتتلغي في أي وقت.
create table if not exists public.hidden_from_viewers (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, viewer_id),
  check (owner_id <> viewer_id)
);
alter table public.hidden_from_viewers enable row level security;
drop policy if exists hfv_owner_all on public.hidden_from_viewers;
create policy hfv_owner_all on public.hidden_from_viewers for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create or replace function private.owner_hides_from_me(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_owner is distinct from auth.uid() and auth.uid() is not null
    and exists (select 1 from public.hidden_from_viewers h where h.owner_id = p_owner and h.viewer_id = auth.uid());
$$;
grant execute on function private.owner_hides_from_me(uuid) to authenticated;

do $$ begin
  drop policy if exists hfv_posts on public.posts;
  create policy hfv_posts on public.posts as restrictive for select to authenticated using (not private.owner_hides_from_me(author_id));
  drop policy if exists hfv_stories on public.stories;
  create policy hfv_stories on public.stories as restrictive for select to authenticated using (not private.owner_hides_from_me(user_id));
  drop policy if exists hfv_highlights on public.story_highlights;
  create policy hfv_highlights on public.story_highlights as restrictive for select to authenticated using (not private.owner_hides_from_me(user_id));
  drop policy if exists hfv_pstories on public.public_stories;
  create policy hfv_pstories on public.public_stories as restrictive for select to authenticated using (not private.owner_hides_from_me(user_id));
end $$;

create or replace function public.set_hidden_from(p_viewer uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_viewer = auth.uid() then return; end if;
  if p_hidden then
    insert into public.hidden_from_viewers(owner_id, viewer_id) values (auth.uid(), p_viewer) on conflict do nothing;
  else
    delete from public.hidden_from_viewers where owner_id = auth.uid() and viewer_id = p_viewer;
  end if;
end $$;
grant execute on function public.set_hidden_from(uuid, boolean) to authenticated;
