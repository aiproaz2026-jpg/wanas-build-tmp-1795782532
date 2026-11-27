alter table public.posts alter column audience set default 'public';
update public.posts set audience='public' where audience is null;
-- friendship source of truth is public.friends (unfriend deletes from it)
create or replace function private.hidden_from_me(p_owner uuid) returns boolean
 language sql stable security definer set search_path to '' as $$
  select p_owner is distinct from auth.uid()
    and auth.uid() is not null
    and exists (select 1 from public.profiles p where p.id = p_owner and p.account_locked)
    and not exists (select 1 from public.friends f
        where (f.user_a::text = p_owner::text and f.user_b::text = auth.uid()::text)
           or (f.user_a::text = auth.uid()::text and f.user_b::text = p_owner::text))
    and not (exists (select 1 from public.follows a where a.follower_id = auth.uid() and a.followed_id = p_owner)
         and exists (select 1 from public.follows b where b.follower_id = p_owner and b.followed_id = auth.uid()));
$$;
drop policy if exists posts_visible_audience on public.posts;
create policy posts_visible_audience on public.posts as restrictive for select to authenticated
  using (author_id = auth.uid() or private.is_admin(auth.uid()) or private.can_view_post(id));
