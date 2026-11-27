-- Stream B: قفل الحساب. A locked account shows only its profile card to people who are not friends / mutual followers.
alter table public.profiles add column if not exists account_locked boolean not null default false;

create or replace function private.hidden_from_me(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_owner is distinct from auth.uid()
    and auth.uid() is not null
    and exists (select 1 from public.profiles p where p.id = p_owner and p.account_locked)
    and not exists (select 1 from public.friend_requests f where f.status = 'accepted'
        and ((f.from_user::text = p_owner::text and f.to_user::text = auth.uid()::text) or (f.from_user::text = auth.uid()::text and f.to_user::text = p_owner::text)))
    and not (exists (select 1 from public.follows a where a.follower_id = auth.uid() and a.followed_id = p_owner)
         and exists (select 1 from public.follows b where b.follower_id = p_owner and b.followed_id = auth.uid()));
$$;
grant execute on function private.hidden_from_me(uuid) to authenticated;

create or replace function public.set_account_locked(p_locked boolean) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set account_locked = p_locked where id = auth.uid();
$$;
-- viewer-side check so the app can show the "الحساب مقفول" notice
create or replace function public.profile_is_hidden(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select private.hidden_from_me(p_owner); $$;
grant execute on function public.set_account_locked(boolean), public.profile_is_hidden(uuid) to authenticated;

do $$ begin
  -- restrictive policies are ANDed with the existing permissive ones, so nothing else needs to change
  drop policy if exists locked_account_posts on public.posts;
  create policy locked_account_posts on public.posts as restrictive for select to authenticated using (not private.hidden_from_me(author_id));
  drop policy if exists locked_account_stories on public.stories;
  create policy locked_account_stories on public.stories as restrictive for select to authenticated using (not private.hidden_from_me(user_id));
  drop policy if exists locked_account_highlights on public.story_highlights;
  create policy locked_account_highlights on public.story_highlights as restrictive for select to authenticated using (not private.hidden_from_me(user_id));
  drop policy if exists locked_account_pstories on public.public_stories;
  create policy locked_account_pstories on public.public_stories as restrictive for select to authenticated using (not private.hidden_from_me(user_id));
  drop policy if exists locked_account_private on public.profile_private;
  create policy locked_account_private on public.profile_private as restrictive for select to authenticated using (not private.hidden_from_me(user_id));
  drop policy if exists locked_account_follows on public.follows;
  create policy locked_account_follows on public.follows as restrictive for select to authenticated
    using (follower_id = auth.uid() or followed_id = auth.uid() or not (private.hidden_from_me(follower_id) or private.hidden_from_me(followed_id)));
end $$;
