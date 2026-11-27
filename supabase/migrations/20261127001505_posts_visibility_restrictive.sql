-- Restrictive read policies so posts/reactions/comments honor audience, blocks and locked accounts.
drop policy if exists posts_visible_audience on public.posts;
create policy posts_visible_audience on public.posts as restrictive for select to authenticated
  using (author_id = auth.uid() or private.is_admin(auth.uid()) or audience is null or private.can_view_post(id));
drop policy if exists post_reactions_visible_audience on public.post_reactions;
create policy post_reactions_visible_audience on public.post_reactions as restrictive for select to authenticated
  using (user_id = auth.uid() or private.is_admin(auth.uid()) or private.can_view_post(post_id));
drop policy if exists comments_visible_audience on public.comments;
create policy comments_visible_audience on public.comments as restrictive for select to authenticated
  using (author_id = auth.uid() or private.is_admin(auth.uid()) or private.can_view_post(post_id));
