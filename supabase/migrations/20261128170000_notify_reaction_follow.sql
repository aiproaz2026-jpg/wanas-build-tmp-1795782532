-- إشعارات التفاعل والمتابعة من الباك إند (كانت مش بتتولّد خالص، فالشاشة ما كانتش بتعرض التفاعل ولا عدّاده).
create or replace function public.notify_on_reaction()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare post_author uuid; total int; existing uuid;
begin
  select author_id into post_author from public.posts where id = new.post_id;
  if post_author is null or post_author = new.user_id then return new; end if;
  if exists (select 1 from public.muted_users m where m.muter_id = post_author and m.muted_user_id = new.user_id)
     or exists (select 1 from public.blocks b where b.blocker_id = post_author and b.blocked_id = new.user_id) then
    return new;
  end if;
  select count(*) into total from public.post_reactions where post_id = new.post_id;
  select id into existing from public.notifications
    where recipient_id = post_author and kind = 'reaction' and post_id = new.post_id and read_at is null
    order by created_at desc limit 1;
  if existing is not null then
    update public.notifications
       set actor_id = new.user_id, created_at = now(),
           payload = jsonb_build_object('post', new.post_id, 'post_id', new.post_id, 'type', new.reaction, 'count', total)
     where id = existing;
  else
    insert into public.notifications (recipient_id, actor_id, kind, post_id, payload)
    values (post_author, new.user_id, 'reaction', new.post_id,
            jsonb_build_object('post', new.post_id, 'post_id', new.post_id, 'type', new.reaction, 'count', total));
  end if;
  return new;
exception when others then
  return new; -- الإشعار عمره ما يوقف التفاعل
end $$;

drop trigger if exists trg_notify_on_reaction on public.post_reactions;
create trigger trg_notify_on_reaction after insert or update of reaction on public.post_reactions
  for each row execute function public.notify_on_reaction();

create or replace function public.notify_on_follow()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.followed_id is null or new.follower_id is null or new.followed_id = new.follower_id then return new; end if;
  if exists (select 1 from public.blocks b where b.blocker_id = new.followed_id and b.blocked_id = new.follower_id) then return new; end if;
  insert into public.notifications (recipient_id, actor_id, kind, payload)
  values (new.followed_id, new.follower_id, 'follow', '{}'::jsonb);
  return new;
exception when others then
  return new;
end $$;

drop trigger if exists trg_notify_on_follow on public.follows;
create trigger trg_notify_on_follow after insert on public.follows
  for each row execute function public.notify_on_follow();
