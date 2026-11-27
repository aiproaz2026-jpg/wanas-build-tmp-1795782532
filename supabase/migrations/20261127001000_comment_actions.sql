alter table public.comments add column if not exists pinned_at timestamptz;
delete from public.comment_reactions a using public.comment_reactions b where a.ctid < b.ctid and a.comment_id = b.comment_id and a.user_id = b.user_id;
create unique index if not exists comment_reactions_one_per_user on public.comment_reactions(comment_id, user_id);
alter table public.comment_reactions enable row level security;
drop policy if exists comment_reactions_read on public.comment_reactions;
drop policy if exists comment_reactions_ins on public.comment_reactions;
drop policy if exists comment_reactions_del on public.comment_reactions;
create policy comment_reactions_read on public.comment_reactions for select to authenticated using (true);
create policy comment_reactions_ins on public.comment_reactions for insert to authenticated with check (user_id = auth.uid());
create policy comment_reactions_del on public.comment_reactions for delete to authenticated using (user_id = auth.uid());

create or replace function public.pin_comment(p_comment uuid, p_pin boolean) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare pid uuid;
begin
  select post_id into pid from public.comments where id = p_comment;
  if pid is null or not exists (select 1 from public.posts where id = pid and author_id = auth.uid()) then raise exception 'only post owner'; end if;
  if p_pin then update public.comments set pinned_at = null where post_id = pid and pinned_at is not null; end if;
  update public.comments set pinned_at = case when p_pin then now() else null end where id = p_comment;
end $$;
revoke all on function public.pin_comment(uuid, boolean) from public, anon;
grant execute on function public.pin_comment(uuid, boolean) to authenticated;
