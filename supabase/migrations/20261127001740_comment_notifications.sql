-- Stream D: comment/reply notifications (none existed). Voice comments carry a text label; the app plays audio via comments.audio_path.
create or replace function public.notify_on_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare post_author uuid; parent_author uuid; label text; pl jsonb;
begin
  label := case when new.audio_path is not null then '🎤 تعليق صوتي'
                when new.gif_url is not null then 'GIF' when new.sticker_url is not null then 'ملصق'
                when new.image_url is not null then '📷 صورة' when new.video_url is not null then '🎬 فيديو'
                else left(coalesce(new.body, ''), 120) end;
  pl := jsonb_build_object('post_id', new.post_id, 'comment_id', new.id, 'text', label, 'audio', new.audio_path is not null);
  select author_id into post_author from public.posts where id = new.post_id;
  if new.parent_id is not null then select author_id into parent_author from public.comments where id = new.parent_id; end if;
  if parent_author is not null and parent_author <> new.author_id
     and not exists (select 1 from public.muted_users m where m.muter_id = parent_author and m.muted_user_id = new.author_id)
     and not exists (select 1 from public.blocks b where b.blocker_id = parent_author and b.blocked_id = new.author_id) then
    insert into public.notifications (recipient_id, actor_id, kind, post_id, payload) values (parent_author, new.author_id, 'reply', new.post_id, pl);
  end if;
  if post_author is not null and post_author <> new.author_id and post_author is distinct from parent_author
     and not exists (select 1 from public.muted_users m where m.muter_id = post_author and m.muted_user_id = new.author_id)
     and not exists (select 1 from public.blocks b where b.blocker_id = post_author and b.blocked_id = new.author_id) then
    insert into public.notifications (recipient_id, actor_id, kind, post_id, payload) values (post_author, new.author_id, 'comment', new.post_id, pl);
  end if;
  return new;
exception when others then
  return new; -- never block a comment because of a notification problem
end $$;
revoke all on function public.notify_on_comment() from public, anon, authenticated;
drop trigger if exists trg_notify_on_comment on public.comments;
create trigger trg_notify_on_comment after insert on public.comments for each row execute function public.notify_on_comment();
