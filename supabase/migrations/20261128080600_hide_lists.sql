-- إخفاء قائمة المتابعين / المتابَعين / الأصدقاء. السيرفر هو اللي بيطبّق، والمالك بيشوف قوايمه.
alter table public.profiles
  add column if not exists hide_followers boolean not null default false,
  add column if not exists hide_following boolean not null default false,
  add column if not exists hide_friends boolean not null default false;

create or replace function private.follow_row_hidden(p_follower uuid, p_followed uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is distinct from p_follower
    and auth.uid() is distinct from p_followed
    and (
      exists (select 1 from public.profiles p where p.id = p_followed and p.hide_followers)
      or exists (select 1 from public.profiles p where p.id = p_follower and p.hide_following)
    );
$$;
grant execute on function private.follow_row_hidden(uuid, uuid) to authenticated;

drop policy if exists hide_lists_follows on public.follows;
create policy hide_lists_follows on public.follows as restrictive for select to authenticated
  using (not private.follow_row_hidden(follower_id, followed_id));

-- الأصدقاء: الجدول أصلًا مقصور على الطرفين (friends_participants)، فالقايمة مش بتظهر لحد غيرك.
create or replace function public.set_list_privacy(p_followers boolean, p_following boolean, p_friends boolean) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set hide_followers = p_followers, hide_following = p_following, hide_friends = p_friends where id = auth.uid();
$$;
grant execute on function public.set_list_privacy(boolean, boolean, boolean) to authenticated;

-- أعداد حقيقية للمتابعين/المتابَعين/الأصدقاء لصاحب الحساب، وNULL للغريب لو مخفية
create or replace function public.profile_list_counts(p_user uuid)
returns table(followers bigint, following bigint, friends bigint) language sql stable security definer set search_path = '' as $$
  select
    case when p_user = auth.uid() or not coalesce(pr.hide_followers, false) then (select count(*) from public.follows f where f.followed_id = p_user) end,
    case when p_user = auth.uid() or not coalesce(pr.hide_following, false) then (select count(*) from public.follows f where f.follower_id = p_user) end,
    case when p_user = auth.uid() or not coalesce(pr.hide_friends, false) then (select count(*) from public.friends fr where fr.user_a = p_user::text or fr.user_b = p_user::text) end
  from (select 1) s left join public.profiles pr on pr.id = p_user
  where not private.hidden_from_me(p_user) or p_user = auth.uid();
$$;
grant execute on function public.profile_list_counts(uuid) to authenticated;
