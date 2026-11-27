-- 1608: تم التراجع عن فرض posts.allow_comments على السيرفر (بيانات قديمة كتير قيمتها false). no-op آمن.
drop policy if exists comments_allow_flag on public.comments;
drop function if exists private.post_accepts_comments(uuid);
