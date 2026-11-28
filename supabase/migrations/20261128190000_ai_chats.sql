create table if not exists public.ai_chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '',
  messages jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists ai_chats_user_updated on public.ai_chats (user_id, updated_at desc);
alter table public.ai_chats enable row level security;
drop policy if exists ai_chats_owner_select on public.ai_chats;
drop policy if exists ai_chats_owner_insert on public.ai_chats;
drop policy if exists ai_chats_owner_update on public.ai_chats;
drop policy if exists ai_chats_owner_delete on public.ai_chats;
create policy ai_chats_owner_select on public.ai_chats for select to authenticated using (user_id = auth.uid());
create policy ai_chats_owner_insert on public.ai_chats for insert to authenticated with check (user_id = auth.uid());
create policy ai_chats_owner_update on public.ai_chats for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy ai_chats_owner_delete on public.ai_chats for delete to authenticated using (user_id = auth.uid());
alter table public.ai_chats add column if not exists pinned boolean not null default false;
