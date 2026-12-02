-- مين يقدر يوسمني + شيل وسمي + قايمة المتوسم فيها
alter table public.profiles add column if not exists tag_policy text not null default 'everyone';
do $$ begin
  alter table public.profiles add constraint profiles_tag_policy_chk check (tag_policy in ('everyone','following','nobody'));
exception when duplicate_object then null; end $$;

create index if not exists posts_media_gin on public.posts using gin (media jsonb_path_ops);

create or replace function public.can_tag(p_tagger uuid, p_target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_tagger = p_target then true
    else coalesce((select case pr.tag_policy
        when 'nobody' then false
        when 'following' then exists (select 1 from public.follows f where f.follower_id = p_target and f.followed_id = p_tagger)
        else true end
      from public.profiles pr where pr.id = p_target), true)
  end;
$$;

-- ترجّع بس اللي المستخدم الحالي يقدر يوسمهم
create or replace function public.taggable_ids(p_ids uuid[]) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(i), '{}') from unnest(p_ids) i where public.can_tag(auth.uid(), i);
$$;
grant execute on function public.taggable_ids(uuid[]) to authenticated;

-- تنفيذ من السيرفر: أي وسم جديد لشخص مش مسموح بيتشال (الوسوم القديمة مش بتتأثر)
create or replace function public.posts_strip_disallowed_tags() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  new_media jsonb := '[]'::jsonb;
  item jsonb; tags jsonb; t jsonb; old_ids text[];
begin
  if new.media is null or jsonb_typeof(new.media) <> 'array' then return new; end if;
  old_ids := case when tg_op = 'UPDATE' and old.media is not null and jsonb_typeof(old.media) = 'array'
    then coalesce((select array_agg(x->>'id') from jsonb_array_elements(old.media) i, jsonb_array_elements(coalesce(i->'tags','[]'::jsonb)) x), '{}')
    else '{}' end;
  for item in select * from jsonb_array_elements(new.media) loop
    if jsonb_typeof(item->'tags') = 'array' then
      tags := '[]'::jsonb;
      for t in select * from jsonb_array_elements(item->'tags') loop
        if (t->>'id') = any(old_ids) or (t->>'id') = new.author_id::text
           or public.can_tag(new.author_id, nullif(t->>'id','')::uuid) then
          tags := tags || jsonb_build_array(t);
        end if;
      end loop;
      item := jsonb_set(item, '{tags}', tags);
    end if;
    new_media := new_media || jsonb_build_array(item);
  end loop;
  new.media := new_media;
  return new;
end $$;
drop trigger if exists posts_strip_tags on public.posts;
create trigger posts_strip_tags before insert or update of media on public.posts
  for each row execute function public.posts_strip_disallowed_tags();

-- شيل وسمي: بيشيل اسم المستخدم الحالي بس من وسوم المنشور
create or replace function public.remove_my_tag(p_post uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := auth.uid()::text; new_media jsonb := '[]'::jsonb; item jsonb;
begin
  if me is null then raise exception 'auth'; end if;
  for item in select * from jsonb_array_elements((select media from public.posts where id = p_post and jsonb_typeof(media)='array')) loop
    if jsonb_typeof(item->'tags') = 'array' then
      item := jsonb_set(item, '{tags}', coalesce((select jsonb_agg(x) from jsonb_array_elements(item->'tags') x where x->>'id' <> me), '[]'::jsonb));
    end if;
    new_media := new_media || jsonb_build_array(item);
  end loop;
  update public.posts set media = new_media where id = p_post;
end $$;
grant execute on function public.remove_my_tag(uuid) to authenticated;
