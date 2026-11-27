create table if not exists public.story_audience_members(
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key(story_id,user_id));
alter table public.story_audience_members enable row level security;
drop policy if exists sam_owner_all on public.story_audience_members;
create policy sam_owner_all on public.story_audience_members for all to authenticated
  using (exists (select 1 from public.stories s where s.id=story_audience_members.story_id and s.user_id=auth.uid()) or user_id=auth.uid())
  with check (exists (select 1 from public.stories s where s.id=story_audience_members.story_id and s.user_id=auth.uid()));
CREATE OR REPLACE FUNCTION private.can_view_story(p_kind text, p_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid := auth.uid(); owner uuid; aud text; del timestamptz; exp timestamptz; is_friend boolean; fof text;
begin
  if actor is null or p_id is null then return false; end if;
  if p_kind = 'public' then
    select s.user_id, 'public', s.deleted_at, s.expires_at into owner, aud, del, exp from public.public_stories s where s.id::text = p_id;
  else
    select s.user_id, coalesce(s.audience, 'public'), s.deleted_at, null into owner, aud, del, exp from public.stories s where s.id::text = p_id;
  end if;
  if owner is null then return false; end if;
  if actor = owner then return true; end if;
  if del is not null then return false; end if;
  if p_kind = 'public' and exp is not null and exp <= now() then return false; end if;
  if exists (select 1 from public.blocks b where (b.blocker_id = actor and b.blocked_id = owner) or (b.blocker_id = owner and b.blocked_id = actor)) then return false; end if;
  is_friend := exists (select 1 from public.friends f where (f.user_a::text = actor::text and f.user_b::text = owner::text) or (f.user_a::text = owner::text and f.user_b::text = actor::text));
  if aud = 'public' then return true; end if;
  if aud = 'specific' then return p_kind <> 'public' and exists (select 1 from public.story_audience_members m where m.story_id::text = p_id and m.user_id = actor); end if;
  if aud = 'friends' then return is_friend; end if;
  if aud = 'close_friends' then return exists (select 1 from public.close_circle c where c.user_id::text = owner::text and c.friend_id::text = actor::text); end if;
  if aud = 'except_friends' then return not is_friend; end if;
  if aud = 'friends_of_friends' then
    if is_friend then return true; end if;
    for fof in select case when f.user_a::text = owner::text then f.user_b else f.user_a end from public.friends f where f.user_a::text = owner::text or f.user_b::text = owner::text loop
      if exists (select 1 from public.friends f2 where (f2.user_a::text = actor::text and f2.user_b::text = fof::text) or (f2.user_b::text = actor::text and f2.user_a::text = fof::text)) then return true; end if;
    end loop;
    return false;
  end if;
  return false;
end $function$
;
