-- إشعارات القصص: تفاعل، تعليق، مشاهدة. قبل كده مفيش حاجة بتتولّد لصاحب القصة،
-- وكمان story_views ماكانش فيه سياسة قراءة فصاحب القصة مكانش يشوف مين شاف.
create or replace function private.story_owner(p_kind text, p_id uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case when p_kind = 'public' then (select user_id from public.public_stories where id = p_id)
              else (select user_id from public.stories where id = p_id) end
$$;

create or replace function private.story_actor_name(p_uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(display_name, ''), nullif(username, ''), 'ونس') from public.profiles where id = p_uid
$$;

create or replace function public.notify_story_reaction() returns trigger
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  o := private.story_owner(new.story_kind, new.story_id);
  if o is null or o = new.user_id then return new; end if;
  if exists (select 1 from public.blocks b where b.blocker_id = o and b.blocked_id = new.user_id)
     or exists (select 1 from public.muted_users m where m.muter_id = o and m.muted_user_id = new.user_id) then return new; end if;
  insert into public.notifications (recipient_id, actor_id, kind, title, payload)
  values (o, new.user_id, 'reaction', private.story_actor_name(new.user_id),
          jsonb_build_object('story_id', new.story_id, 'story_kind', new.story_kind, 'text', 'تفاعل مع قصتك'));
  return new;
exception when others then return new;
end $$;
drop trigger if exists trg_notify_story_reaction on public.story_reactions;
create trigger trg_notify_story_reaction after insert on public.story_reactions
  for each row execute function public.notify_story_reaction();

create or replace function public.notify_story_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  o := coalesce(new.owner_id, private.story_owner(new.story_kind, new.story_id));
  if o is null or o = new.user_id then return new; end if;
  if exists (select 1 from public.blocks b where b.blocker_id = o and b.blocked_id = new.user_id)
     or exists (select 1 from public.muted_users m where m.muter_id = o and m.muted_user_id = new.user_id) then return new; end if;
  insert into public.notifications (recipient_id, actor_id, kind, title, payload)
  values (o, new.user_id, 'comment', private.story_actor_name(new.user_id),
          jsonb_build_object('story_id', new.story_id, 'story_kind', new.story_kind, 'text', 'علّق على قصتك'));
  return new;
exception when others then return new;
end $$;
drop trigger if exists trg_notify_story_comment on public.story_comments;
create trigger trg_notify_story_comment after insert on public.story_comments
  for each row execute function public.notify_story_comment();

-- مشاهدة: إشعار واحد غير مقروء لكل قصة (بنحدّثه بدل ما نبعت push لكل مشاهد).
create or replace function public.notify_story_view() returns trigger
language plpgsql security definer set search_path = public as $$
declare o uuid; existing uuid; total int;
begin
  o := private.story_owner('home', new.story_id);
  if o is null or o = new.viewer_id then return new; end if;
  if exists (select 1 from public.blocks b where b.blocker_id = o and b.blocked_id = new.viewer_id) then return new; end if;
  select count(*) into total from public.story_views where story_id = new.story_id;
  select id into existing from public.notifications
   where recipient_id = o and kind = 'story' and read_at is null and payload->>'story_id' = new.story_id::text
   order by created_at desc limit 1;
  if existing is not null then
    update public.notifications set actor_id = new.viewer_id, created_at = now(),
           payload = payload || jsonb_build_object('count', total) where id = existing;
  else
    insert into public.notifications (recipient_id, actor_id, kind, title, payload)
    values (o, new.viewer_id, 'story', private.story_actor_name(new.viewer_id),
            jsonb_build_object('story_id', new.story_id, 'story_kind', 'home', 'text', 'شاهد قصتك', 'count', total));
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists trg_notify_story_view on public.story_views;
create trigger trg_notify_story_view after insert on public.story_views
  for each row execute function public.notify_story_view();

-- قراءة المشاهدات: المشاهد يشوف مشاهداته (علشان الحلقة) وصاحب القصة يشوف مين شاف.
drop policy if exists sv_select on public.story_views;
create policy sv_select on public.story_views for select to authenticated
  using (viewer_id = auth.uid() or private.story_owner('home', story_id) = auth.uid());
