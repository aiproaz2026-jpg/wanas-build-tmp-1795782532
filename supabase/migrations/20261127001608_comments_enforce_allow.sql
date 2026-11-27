-- يمنع التعليق على بوست صاحبه قفل التعليقات (إلا صاحب البوست نفسه). idempotent.
drop policy if exists comments_allow_flag on public.comments;
create policy comments_allow_flag on public.comments as restrictive for insert to authenticated
  with check (exists (select 1 from public.posts p where p.id = post_id and (coalesce(p.allow_comments, true) or p.author_id = auth.uid())));
