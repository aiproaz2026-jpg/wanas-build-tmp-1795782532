-- Owner choices other people's apps must honor (comments, share, save, remix, download, counts, rooms).
create table if not exists public.user_public_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.user_public_prefs enable row level security;
drop policy if exists upp_read on public.user_public_prefs;
create policy upp_read on public.user_public_prefs for select to authenticated using (true);
drop policy if exists upp_ins on public.user_public_prefs;
create policy upp_ins on public.user_public_prefs for insert to authenticated with check (user_id = auth.uid());
drop policy if exists upp_upd on public.user_public_prefs;
create policy upp_upd on public.user_public_prefs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update on public.user_public_prefs to authenticated;
alter publication supabase_realtime add table public.user_public_prefs;

create or replace function private.pref_text(p_user uuid, p_kind text, p_key text, p_def text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select u.prefs->p_kind->>p_key from public.user_public_prefs u where u.user_id = p_user), p_def)
$$;

-- who can comment: post/clip owner's choice, enforced on insert.
create or replace function private.comment_pref_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare owner uuid; mt text; v text; ok boolean;
begin
  if auth.uid() is null then return new; end if;
  select coalesce(p.author_id, p.user_id), p.media_type into owner, mt from public.posts p where p.id = new.post_id;
  if owner is null or owner = new.author_id then return new; end if;
  v := private.pref_text(owner, case when mt = 'video' then 'clips' else 'posts' end, 'whoCanComment', 'all');
  if v = 'none' then raise exception 'comments_closed' using errcode = '42501', hint = 'صاحب المنشور قافل التعليقات'; end if;
  if v = 'friends' then
    ok := exists (select 1 from public.friends f where (f.user_a::text = owner::text and f.user_b::text = new.author_id::text) or (f.user_a::text = new.author_id::text and f.user_b::text = owner::text));
    if not ok then raise exception 'comments_friends_only' using errcode = '42501', hint = 'التعليق للأصدقاء بس'; end if;
  end if;
  return new;
end $$;
drop trigger if exists comment_pref_guard on public.comments;
create trigger comment_pref_guard before insert on public.comments for each row execute function private.comment_pref_guard();
