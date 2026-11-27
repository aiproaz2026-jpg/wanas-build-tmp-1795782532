-- Stream C review fixes: story visibility, comment/reaction/mention integrity, views throttle, atomic post music patch.
drop function if exists private.can_view_story(text, uuid) cascade;
create or replace function private.can_view_story(p_kind text, p_id text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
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
end $$;
grant execute on function private.can_view_story(text, text) to authenticated;

-- stories read: audience-scoped (was using(true))
drop policy if exists stories_read on public.stories;
create policy stories_read on public.stories for select to authenticated using (user_id = auth.uid() or private.can_view_story('home', id::text));

-- reactions
drop policy if exists sr_read on public.story_reactions;
create policy sr_read on public.story_reactions for select to authenticated using (user_id = auth.uid() or private.can_view_story(story_kind, story_id::text));
drop policy if exists sr_ins on public.story_reactions;
create policy sr_ins on public.story_reactions for insert to authenticated with check (user_id = auth.uid() and private.can_view_story(story_kind, story_id::text));
drop policy if exists sr_upd on public.story_reactions;
create policy sr_upd on public.story_reactions for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and private.can_view_story(story_kind, story_id::text));

-- comments
drop policy if exists sc_read on public.story_comments;
create policy sc_read on public.story_comments for select to authenticated using (user_id = auth.uid() or owner_id = auth.uid() or (deleted_at is null and private.can_view_story(story_kind, story_id::text)));
drop policy if exists sc_ins on public.story_comments;
create policy sc_ins on public.story_comments for insert to authenticated with check (
  user_id = auth.uid() and private.can_view_story(story_kind, story_id::text)
  and (story_kind = 'home' or exists (select 1 from public.public_stories s where s.id::text = story_id::text and s.allow_comments)));
drop policy if exists sc_upd on public.story_comments;
create policy sc_upd on public.story_comments for update to authenticated using (user_id = auth.uid() or owner_id = auth.uid()) with check (user_id = auth.uid() or owner_id = auth.uid());

create or replace function public.story_comments_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  if tg_op = 'INSERT' then
    if new.story_kind = 'public' then select user_id into o from public_stories where id::text = new.story_id::text;
    else select user_id into o from stories where id::text = new.story_id::text; end if;
    if o is null then raise exception 'story_not_found'; end if;
    new.owner_id := o; -- never trust the client
    return new;
  end if;
  if new.user_id is distinct from old.user_id or new.owner_id is distinct from old.owner_id or new.story_id is distinct from old.story_id or new.story_kind is distinct from old.story_kind or new.created_at is distinct from old.created_at then
    raise exception 'immutable_columns';
  end if;
  if auth.uid() is not null and auth.uid() <> old.user_id and new.body is distinct from old.body then raise exception 'owner_can_only_delete'; end if;
  return new;
end $$;
drop trigger if exists trg_story_comments_guard on public.story_comments;
create trigger trg_story_comments_guard before insert or update on public.story_comments for each row execute function public.story_comments_guard();

-- mentions
drop policy if exists psm_read on public.public_story_mentions;
create policy psm_read on public.public_story_mentions for select to authenticated using (private.can_view_story('public', story_id::text));
drop policy if exists psm_ins on public.public_story_mentions;
create policy psm_ins on public.public_story_mentions for insert to authenticated with check (
  exists (select 1 from public.public_stories s where s.id::text = story_id::text and s.user_id = auth.uid())
  and exists (select 1 from public.profiles p where p.id = public.public_story_mentions.mentioned_user_id)
  and not exists (select 1 from public.blocks b where (b.blocker_id = mentioned_user_id and b.blocked_id = auth.uid())));

-- public stories: immutable owner/created_at, clamp expires_at (stories are never auto-deleted; only the owner can edit)
create or replace function public.public_stories_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.expires_at := coalesce(least(new.expires_at, now() + interval '30 days'), now() + interval '24 hours');
    new.deleted_at := null;
    return new;
  end if;
  if new.user_id is distinct from old.user_id or new.created_at is distinct from old.created_at then raise exception 'immutable_columns'; end if;
  if new.expires_at is distinct from old.expires_at then new.expires_at := least(new.expires_at, now() + interval '30 days'); end if;
  return new;
end $$;
drop trigger if exists trg_public_stories_guard on public.public_stories;
create trigger trg_public_stories_guard before insert or update on public.public_stories for each row execute function public.public_stories_guard();

-- views: invoker (post visibility via RLS), skip author, throttle 30 min
drop function if exists public.record_post_view(uuid);
create or replace function public.record_post_view(p_post uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare a uuid;
begin
  if auth.uid() is null then return; end if;
  select author_id into a from posts where id = p_post;
  if a is null or a = auth.uid() then return; end if;
  if not private.can_view_post(p_post) then return; end if;
  insert into post_views(post_id, viewer_id) values (p_post, auth.uid())
  on conflict (post_id, viewer_id) do update set views = post_views.views + 1, last_at = now() where post_views.last_at < now() - interval '30 minutes';
end $$;
grant execute on function public.record_post_view(uuid) to authenticated;
drop policy if exists pv_sel on public.post_views;
create policy pv_sel on public.post_views for select to authenticated using (viewer_id = auth.uid());
drop policy if exists pv_ins on public.post_views;
create policy pv_ins on public.post_views for insert to authenticated with check (viewer_id = auth.uid());
drop policy if exists pv_upd on public.post_views;
create policy pv_upd on public.post_views for update to authenticated using (viewer_id = auth.uid()) with check (viewer_id = auth.uid());

-- atomic merge of keys into posts.music (no read-modify-write race)
create or replace function public.patch_post_music(p_post uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  update posts set music = coalesce(music, '{}'::jsonb) || p_patch where id = p_post and author_id = auth.uid() returning music into r;
  if r is null then raise exception 'not allowed'; end if;
  return r;
end $$;
grant execute on function public.patch_post_music(uuid, jsonb) to authenticated;
