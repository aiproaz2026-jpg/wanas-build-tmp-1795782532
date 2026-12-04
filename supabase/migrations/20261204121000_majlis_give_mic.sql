-- Host/moderator hands the mic directly to any number of listeners, one by one (no raised hand needed).
-- No single-speaker cap: the host's explicit grant is never blocked by the stage counter.
create or replace function public.give_mic(p_room uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text := private.m_staff_target(p_room, p_target);
begin
  perform set_config('wanas.rpc','1',true);
  if t <> 'listener' then raise exception 'target is not a listener' using errcode = '42501'; end if;
  if private.m_banned(p_room, p_target) then raise exception 'banned' using errcode = '42501'; end if;
  update public.majlis_members set role = 'speaker', hand_raised_at = null, invited_to_speak = false where room_id = p_room and user_id = p_target;
  update public.majlis_requests set status = 'approved' where room_id = p_room and user_id = p_target;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.give_mic(uuid, uuid) from public, anon;
grant execute on function public.give_mic(uuid, uuid) to authenticated;

-- approve_hand: نفس القاعدة — موافقة المضيف على يد مرفوعة مش بتتقفل بعدد المقاعد.
-- (حد المقاعد speaker_slots فضل بس للموافقة التلقائية autoAccept.)
create or replace function public.approve_hand(p_room uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text := private.m_staff_target(p_room, p_target); h timestamptz;
begin
  perform set_config('wanas.rpc','1',true);
  if t <> 'listener' then raise exception 'target is not a listener' using errcode = '42501'; end if;
  select hand_raised_at into h from public.majlis_members where room_id = p_room and user_id = p_target;
  if h is null then raise exception 'no raised hand' using errcode = '42501'; end if;
  if private.m_banned(p_room, p_target) then raise exception 'banned' using errcode = '42501'; end if;
  update public.majlis_members set role = 'speaker', hand_raised_at = null, invited_to_speak = false where room_id = p_room and user_id = p_target;
  update public.majlis_requests set status = 'approved' where room_id = p_room and user_id = p_target;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.approve_hand(uuid, uuid) from public, anon;
grant execute on function public.approve_hand(uuid, uuid) to authenticated;
