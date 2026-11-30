-- locked accounts: following needs the owner's acceptance
create table if not exists public.follow_requests (
  requester_id uuid not null references auth.users(id) on delete cascade,
  target_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (requester_id, target_id)
);
alter table public.follow_requests enable row level security;
drop policy if exists fr_read on public.follow_requests;
create policy fr_read on public.follow_requests for select to authenticated using (requester_id = auth.uid() or target_id = auth.uid());
revoke all on public.follow_requests from anon;
grant select on public.follow_requests to authenticated;

create or replace function private.locked_for_me(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_owner is distinct from auth.uid()
    and exists (select 1 from public.profiles p where p.id = p_owner and p.account_locked)
    and not exists (select 1 from public.friends f
        where (f.user_a::text = p_owner::text and f.user_b::text = auth.uid()::text)
           or (f.user_a::text = auth.uid()::text and f.user_b::text = p_owner::text));
$$;

-- a direct follow of a locked account is no longer allowed (must go through follow_user / acceptance)
drop policy if exists follows_ins on public.follows;
create policy follows_ins on public.follows for insert to authenticated
  with check (follower_id = auth.uid() and not private.locked_for_me(followed_id));

-- locked profile content: visible to friends or to accepted followers
create or replace function private.hidden_from_me(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_owner is distinct from auth.uid()
    and auth.uid() is not null
    and exists (select 1 from public.profiles p where p.id = p_owner and p.account_locked)
    and not exists (select 1 from public.friends f
        where (f.user_a::text = p_owner::text and f.user_b::text = auth.uid()::text)
           or (f.user_a::text = auth.uid()::text and f.user_b::text = p_owner::text))
    and not exists (select 1 from public.follows a where a.follower_id = auth.uid() and a.followed_id = p_owner);
$$;

create or replace function public.follow_user(p_target uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  if p_target is null or p_target = v_me then raise exception 'bad_target'; end if;
  if exists (select 1 from public.blocks b where (b.blocker_id = v_me and b.blocked_id = p_target) or (b.blocker_id = p_target and b.blocked_id = v_me)) then raise exception 'blocked'; end if;
  if exists (select 1 from public.follows where follower_id = v_me and followed_id = p_target) then return 'following'; end if;
  if private.locked_for_me(p_target) then
    insert into public.follow_requests(requester_id, target_id) values (v_me, p_target) on conflict do nothing;
    if not exists (select 1 from public.notifications where recipient_id = p_target and actor_id = v_me and kind = 'follow_request' and read_at is null) then
      insert into public.notifications(recipient_id, actor_id, kind, payload) values (p_target, v_me, 'follow_request', '{}'::jsonb);
    end if;
    return 'requested';
  end if;
  insert into public.follows(follower_id, followed_id) values (v_me, p_target);
  return 'following';
end $$;

create or replace function public.cancel_follow_request(p_target uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.follow_requests where requester_id = auth.uid() and target_id = p_target;
  delete from public.notifications where recipient_id = p_target and actor_id = auth.uid() and kind = 'follow_request';
end $$;

create or replace function public.respond_follow_request(p_requester uuid, p_accept boolean) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.follow_requests where requester_id = p_requester and target_id = v_me) then raise exception 'no_request'; end if;
  delete from public.follow_requests where requester_id = p_requester and target_id = v_me;
  delete from public.notifications where recipient_id = v_me and actor_id = p_requester and kind = 'follow_request';
  if p_accept then
    if not exists (select 1 from public.follows where follower_id = p_requester and followed_id = v_me) then
      insert into public.follows(follower_id, followed_id) values (p_requester, v_me);
    end if;
    insert into public.notifications(recipient_id, actor_id, kind, payload) values (p_requester, v_me, 'follow_accept', '{}'::jsonb);
    return 'accepted';
  end if;
  return 'declined';
end $$;

create or replace function public.my_follow_state(p_target uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.follows where follower_id = auth.uid() and followed_id = p_target) then 'following'
    when exists (select 1 from public.follow_requests where requester_id = auth.uid() and target_id = p_target) then 'requested'
    else 'none' end;
$$;

revoke all on function public.follow_user(uuid), public.cancel_follow_request(uuid), public.respond_follow_request(uuid, boolean), public.my_follow_state(uuid) from public, anon;
grant execute on function public.follow_user(uuid), public.cancel_follow_request(uuid), public.respond_follow_request(uuid, boolean), public.my_follow_state(uuid) to authenticated;
