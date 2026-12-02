create table if not exists public.starred_messages (
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.direct_messages(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);
alter table public.starred_messages enable row level security;
drop policy if exists sm_sel on public.starred_messages;
create policy sm_sel on public.starred_messages for select to authenticated using (user_id = auth.uid());
drop policy if exists sm_ins on public.starred_messages;
create policy sm_ins on public.starred_messages for insert to authenticated with check (user_id = auth.uid() and exists (select 1 from public.direct_messages d where d.id = message_id));
drop policy if exists sm_del on public.starred_messages;
create policy sm_del on public.starred_messages for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.starred_messages to authenticated;
