-- طلب الانضمام للمجالس: مفيش أي مسار كان بيقدر ينشئ طلب انضمام
-- (الـRLS على majlis_join_requests بيمنع الإدخال المباشر، والكلاينت كان بيقرأ ويقرر بس).
-- الدالة دي بتعمل الطلب لو المجلس محتاج موافقة، أو بتضيف العضو مباشرة لو مش محتاج.
create or replace function public.majlis_request_join(p_room uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  me uuid := auth.uid();
  host uuid;
  needs boolean;
  existing text;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  select host_id into host from public.majlis_rooms where id = p_room;
  if host is null then raise exception 'room_not_found' using errcode = 'P0002'; end if;
  if host = me then return jsonb_build_object('status', 'host'); end if;

  select status into existing from public.majlis_join_requests
   where room_id = p_room and user_id = me order by created_at desc limit 1;
  if existing = 'approved' then return jsonb_build_object('status', 'approved'); end if;
  if existing = 'pending' then return jsonb_build_object('status', 'pending'); end if;

  needs := private.majlis_pref_bool(host, p_room, 'approveJoin'::text, true);
  if not needs then
    insert into public.majlis_members (room_id, user_id, role)
    values (p_room, me, 'listener')
    on conflict do nothing;
    return jsonb_build_object('status', 'joined');
  end if;

  insert into public.majlis_join_requests (room_id, user_id, status)
  values (p_room, me, 'pending');
  return jsonb_build_object('status', 'pending');
end
$$;

grant execute on function public.majlis_request_join(uuid) to authenticated;
