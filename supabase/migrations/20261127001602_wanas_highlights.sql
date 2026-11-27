-- Stream C: "أبرز الونسات" (profile highlights): named circles with cover; items snapshot posts/stories.
create table if not exists public.wanas_highlights (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 24),
  cover_url text,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.wanas_highlight_items (
  id uuid primary key default gen_random_uuid(),
  highlight_id uuid not null references public.wanas_highlights(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('post','story')),
  ref_id uuid not null,
  media_url text,
  media_type text,
  caption text,
  created_at timestamptz not null default now(),
  unique (highlight_id, kind, ref_id)
);
create index if not exists wanas_highlights_owner_idx on public.wanas_highlights(owner_id, sort);
create index if not exists wanas_highlight_items_hl_idx on public.wanas_highlight_items(highlight_id, created_at);
alter table public.wanas_highlights enable row level security;
alter table public.wanas_highlight_items enable row level security;
drop policy if exists wh_read on public.wanas_highlights;
create policy wh_read on public.wanas_highlights for select to authenticated using (true);
drop policy if exists wh_write on public.wanas_highlights;
create policy wh_write on public.wanas_highlights for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists whi_read on public.wanas_highlight_items;
create policy whi_read on public.wanas_highlight_items for select to authenticated using (true);
drop policy if exists whi_write on public.wanas_highlight_items;
create policy whi_write on public.wanas_highlight_items for all to authenticated using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (select 1 from public.wanas_highlights h where h.id = highlight_id and h.owner_id = auth.uid()));

create or replace function public.highlights_limit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from wanas_highlights where owner_id = new.owner_id) >= 20 then raise exception 'highlight_limit'; end if;
  return new;
end $$;
create or replace function public.highlight_items_limit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from wanas_highlight_items where highlight_id = new.highlight_id) >= 100 then raise exception 'highlight_items_limit'; end if;
  return new;
end $$;
drop trigger if exists trg_wh_limit on public.wanas_highlights;
create trigger trg_wh_limit before insert on public.wanas_highlights for each row execute function public.highlights_limit();
drop trigger if exists trg_whi_limit on public.wanas_highlight_items;
create trigger trg_whi_limit before insert on public.wanas_highlight_items for each row execute function public.highlight_items_limit();
