alter table public.muted_users add column if not exists muted_until timestamptz;
CREATE OR REPLACE FUNCTION public.enqueue_push_for_dm()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  st text; held boolean := false; has_req boolean; first_dm boolean;
  uname text; preview text; ttl text;
begin
  if new.deleted_at is not null or new.recipient_id is null or new.sender_id = new.recipient_id then return new; end if;
  if exists (select 1 from public.blocks b where (b.blocker_id = new.recipient_id and b.blocked_id = new.sender_id)
                                              or (b.blocker_id = new.sender_id and b.blocked_id = new.recipient_id)) then return new; end if;
  if exists (select 1 from public.muted_users m where m.muter_id = new.recipient_id and m.muted_user_id = new.sender_id and (m.muted_until is null or m.muted_until > now())) then return new; end if;

  select r.status, true into st, has_req from public.message_requests r where r.sender_id = new.sender_id and r.recipient_id = new.recipient_id;
  if coalesce(has_req, false) and st is distinct from 'accepted' then
    if st = 'declined' then return new; end if;
    held := true;
    select count(*) = 1 into first_dm from public.direct_messages d where d.sender_id = new.sender_id and d.recipient_id = new.recipient_id;
    if not first_dm then return new; end if; -- held: only one generic push for the whole request
  end if;

  select coalesce(nullif(p.display_name, ''), p.username, 'ونس') into uname from public.profiles p where p.id = new.sender_id;
  preview := case
    when coalesce(new.media_type, '') like 'audio%' or new.media_type = 'voice' then '🎤 رسالة صوتية'
    when coalesce(new.media_type, '') like 'image%' then '📷 صورة'
    when coalesce(new.media_type, '') like 'video%' then '🎬 فيديو'
    when new.viewed_once then '👁 رسالة تُشاهد مرة واحدة'
    else left(coalesce(new.body, ''), 80) end;
  ttl := coalesce(uname, 'ونس');
  if held then ttl := 'ونس'; preview := 'طلب رسالة جديد'; end if;

  insert into public.push_dispatch (user_id, token, title, body, data, status)
  select new.recipient_id, t.token, ttl, preview,
         jsonb_build_object('kind', case when held then 'message_request' else 'dm' end, 'sender_id', new.sender_id, 'message_id', new.id), 'pending'
    from public.push_tokens t
   where coalesce(t.user_id, t.recipient_id) = new.recipient_id and t.token like 'ExponentPushToken[%';
  return new;
exception when others then
  return new; -- a push problem must never block sending a message
end $function$
;
CREATE OR REPLACE FUNCTION private.can_view_post(p_post_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  post_author uuid;
  post_audience text;
  post_deleted timestamptz;
  is_friend boolean;
  friend_of_author text;
begin
  if actor is null or p_post_id is null then return false; end if;
  select p.author_id, p.audience, p.deleted_at
    into post_author, post_audience, post_deleted
    from public.posts p where p.id = p_post_id;
  if not found or post_deleted is not null then return false; end if;
  if exists (select 1 from public.posts x where x.id = p_post_id and x.expires_at is not null and x.expires_at <= now()) and actor <> post_author then return false; end if;
  if actor = post_author then return true; end if;
  if exists (
    select 1 from public.blocks b
     where (b.blocker_id = actor and b.blocked_id = post_author)
        or (b.blocker_id = post_author and b.blocked_id = actor)
  ) then return false; end if;
  if exists (
    select 1 from public.muted_users m
     where m.muter_id = actor and m.muted_user_id = post_author and (m.muted_until is null or m.muted_until > now())
  ) then return false; end if;
  is_friend := exists (
    select 1 from public.friends f
     where (f.user_a::text = actor::text and f.user_b::text = post_author::text)
        or (f.user_a::text = post_author::text and f.user_b::text = actor::text)
  );
  if post_audience = 'public' then return true; end if;
  if post_audience = 'specific' then
    return exists (select 1 from public.post_audience_members m where m.post_id = p_post_id and m.user_id = actor);
  end if;
  if post_audience = 'followers' then
    return exists (select 1 from public.follows f where f.follower_id = actor and f.followed_id = post_author);
  end if;
  if post_audience = 'friends' then return is_friend; end if;
  if post_audience = 'close_friends' then
    return exists (select 1 from public.close_circle c where c.user_id = post_author and c.friend_id = actor);
  end if;
  if post_audience = 'except_friends' then return not is_friend; end if;
  if post_audience = 'friends_of_friends' then
    if is_friend then return true; end if;
    for friend_of_author in
      select case when f.user_a::text = post_author::text then f.user_b::text else f.user_a::text end
        from public.friends f
       where f.user_a::text = post_author::text or f.user_b::text = post_author::text
    loop
      if exists (
        select 1 from public.friends f2
         where (f2.user_a::text = actor::text and f2.user_b::text = friend_of_author)
            or (f2.user_b::text = actor::text and f2.user_a::text = friend_of_author)
      ) then
        return true;
      end if;
    end loop;
    return false;
  end if;
  return false;
end;
$function$
;
