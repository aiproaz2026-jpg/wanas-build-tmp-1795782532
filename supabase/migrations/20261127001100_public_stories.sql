create table if not exists public.public_stories(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  media_url text not null,
  media_type text not null default 'video' check (media_type='video'),
  caption text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  deleted_at timestamptz
);
create index if not exists public_stories_feed on public.public_stories(created_at desc);
alter table public.public_stories enable row level security;
drop policy if exists pstories_read on public.public_stories;
create policy pstories_read on public.public_stories for select to authenticated using (
  deleted_at is null and expires_at > now()
  and not exists (select 1 from public.blocks b where b.blocker_id is not null and ((b.blocker_id=auth.uid() and b.blocked_id=user_id) or (b.blocker_id=user_id and b.blocked_id=auth.uid())))
);
drop policy if exists pstories_own_read on public.public_stories;
create policy pstories_own_read on public.public_stories for select to authenticated using (user_id=auth.uid());
drop policy if exists pstories_ins on public.public_stories;
create policy pstories_ins on public.public_stories for insert to authenticated with check (user_id=auth.uid());
drop policy if exists pstories_upd on public.public_stories;
create policy pstories_upd on public.public_stories for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
alter table public.content_reports add column if not exists public_story_id uuid;
