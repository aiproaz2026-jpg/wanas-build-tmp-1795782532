alter table public.posts add column if not exists expires_at timestamptz;
create table if not exists public.post_audience_members(
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key(post_id,user_id));
alter table public.post_audience_members enable row level security;
drop policy if exists pam_owner_all on public.post_audience_members;
create policy pam_owner_all on public.post_audience_members for all to authenticated
  using (exists (select 1 from public.posts p where p.id=post_audience_members.post_id and p.author_id=auth.uid()) or user_id=auth.uid())
  with check (exists (select 1 from public.posts p where p.id=post_audience_members.post_id and p.author_id=auth.uid()));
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
     where m.muter_id = actor and m.muted_user_id = post_author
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
alter table public.posts drop constraint if exists posts_audience_check;
alter table public.posts add constraint posts_audience_check check (audience = any (array['public','followers','friends','close_friends','friends_of_friends','except_friends','private','specific']));
