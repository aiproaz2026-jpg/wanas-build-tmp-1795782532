create table if not exists public.app_config (key text primary key, value jsonb not null);
alter table public.app_config enable row level security;
drop policy if exists app_config_read on public.app_config;
create policy app_config_read on public.app_config for select using (true);
insert into public.app_config (key, value) values
  ('withdraw_min_egp', '200'), ('min_app_version', '"1.0.0"'), ('update_url', '""')
on conflict (key) do nothing;

create table if not exists public.withdraw_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric not null check (amount > 0),
  method text,
  details text,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);
alter table public.withdraw_requests enable row level security;
drop policy if exists wr_select_own on public.withdraw_requests;
create policy wr_select_own on public.withdraw_requests for select using (auth.uid() = user_id);
drop policy if exists wr_insert_own on public.withdraw_requests;
create policy wr_insert_own on public.withdraw_requests for insert with check (auth.uid() = user_id and status = 'pending');
