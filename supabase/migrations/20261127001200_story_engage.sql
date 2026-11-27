alter table public.public_stories add column if not exists allow_comments boolean not null default true;
create table if not exists public.public_story_mentions(
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.public_stories(id) on delete cascade,
  mentioned_user_id uuid not null references public.profiles(id) on delete cascade,
  unique(story_id, mentioned_user_id));
alter table public.public_story_mentions enable row level security;
create policy psm_read on public.public_story_mentions for select to authenticated using (true);
create policy psm_ins on public.public_story_mentions for insert to authenticated with check (exists(select 1 from public.public_stories s where s.id=story_id and s.user_id=auth.uid()));
create table if not exists public.story_reactions(
  id uuid primary key default gen_random_uuid(),
  story_kind text not null check (story_kind in ('home','public')),
  story_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  unique(story_kind, story_id, user_id));
alter table public.story_reactions enable row level security;
create policy sr_read on public.story_reactions for select to authenticated using (true);
create policy sr_ins on public.story_reactions for insert to authenticated with check (user_id=auth.uid());
create policy sr_upd on public.story_reactions for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy sr_del on public.story_reactions for delete to authenticated using (user_id=auth.uid());
create table if not exists public.story_comments(
  id uuid primary key default gen_random_uuid(),
  story_kind text not null check (story_kind in ('home','public')),
  story_id uuid not null,
  owner_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  deleted_at timestamptz);
create index if not exists story_comments_story on public.story_comments(story_kind, story_id, created_at);
alter table public.story_comments enable row level security;
create policy sc_read on public.story_comments for select to authenticated using (deleted_at is null);
create policy sc_ins on public.story_comments for insert to authenticated with check (user_id=auth.uid() and (story_kind='home' or exists(select 1 from public.public_stories s where s.id=story_id and s.allow_comments)));
create policy sc_upd on public.story_comments for update to authenticated using (user_id=auth.uid() or owner_id=auth.uid());
drop policy if exists sc_read on public.story_comments;
create policy sc_read on public.story_comments for select to authenticated using (deleted_at is null or user_id=auth.uid() or owner_id=auth.uid());
