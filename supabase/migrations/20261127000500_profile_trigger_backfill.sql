-- كل مستخدم جديد في auth.users لازم ليه صف في public.profiles (من غيره النشر بيفشل بخطأ 23503).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  base text;
  uname text;
begin
  base := lower(regexp_replace(coalesce(new.raw_user_meta_data->>'username', split_part(new.email,'@',1), 'user'), '[^a-zA-Z0-9_]', '', 'g'));
  if base = '' then base := 'user'; end if;
  uname := base;
  if exists (select 1 from public.profiles where username = uname) then
    uname := base || substr(replace(new.id::text,'-',''),1,5);
  end if;
  insert into public.profiles (id, username, display_name, avatar_url)
  values (new.id, uname,
          coalesce(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', base),
          new.raw_user_meta_data->>'avatar_url')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- backfill للمستخدمين الموجودين
insert into public.profiles (id, username, display_name)
select u.id,
  case when exists (select 1 from public.profiles p where p.username = lower(regexp_replace(split_part(u.email,'@',1),'[^a-zA-Z0-9_]','','g')))
       then lower(regexp_replace(split_part(u.email,'@',1),'[^a-zA-Z0-9_]','','g')) || substr(replace(u.id::text,'-',''),1,5)
       else lower(regexp_replace(split_part(u.email,'@',1),'[^a-zA-Z0-9_]','','g')) end,
  coalesce(u.raw_user_meta_data->>'display_name', u.raw_user_meta_data->>'full_name', split_part(u.email,'@',1))
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;
