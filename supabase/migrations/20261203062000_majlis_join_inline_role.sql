-- إعادة كتابة دالتَي طلبات الانضمام بدون الاعتماد على private.m_role
-- (النداء كان بيرجع permission denied للمستخدم المسجل حتى بعد security definer).
-- الدور بقى بيتقرأ مباشرة من majlis_members جوه الدالة.
create or replace function public.majlis_join_requests_list(p_room uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  host uuid;
  myrole text;
  out jsonb;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  select host_id into host from public.majlis_rooms where id = p_room;
  select m.role into myrole from public.majlis_members m
   where m.room_id = p_room and m.user_id = me limit 1;
  if me <> host and coalesce(myrole, '') not in ('host', 'moderator') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', j.user_id, 'status', j.status, 'created_at', j.created_at,
    'name', coalesce(pr.display_name, pr.username, 'عضو')) order by j.created_at desc), '[]'::jsonb) into out
  from public.majlis_join_requests j left join public.profiles pr on pr.id = j.user_id
  where j.room_id = p_room and j.status = 'pending';
  return out;
end
$$;

create or replace function public.majlis_join_decide(p_room uuid, p_user uuid, p_approve boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  host uuid;
  myrole text;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  select host_id into host from public.majlis_rooms where id = p_room;
  select m.role into myrole from public.majlis_members m
   where m.room_id = p_room and m.user_id = me limit 1;
  if me <> host and coalesce(myrole, '') <> 'moderator' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.majlis_join_requests
     set status = case when p_approve then 'approved' else 'declined' end,
         decided_at = now(), decided_by = me
   where room_id = p_room and user_id = p_user and status = 'pending';
  if p_approve then
    insert into public.majlis_members (room_id, user_id, role)
    values (p_room, p_user, 'listener')
    on conflict do nothing;
  end if;
  return jsonb_build_object('ok', true, 'approved', p_approve);
end
$$;

grant execute on function public.majlis_join_requests_list(uuid) to authenticated;
grant execute on function public.majlis_join_decide(uuid, uuid, boolean) to authenticated;
