-- majlis_join_decide و majlis_join_requests_list كانوا بيتنفذوا بصلاحية المستخدم،
-- فبيفشلوا بـ"permission denied for function m_role" لأن المستخدم مش مالك private.m_role.
-- الحل: security definer + search_path ثابت + منح التنفيذ للمسجلين، مع نفس منطق الصلاحية الداخلي.
alter function public.majlis_join_decide(uuid, uuid, boolean) security definer;
alter function public.majlis_join_decide(uuid, uuid, boolean) set search_path = public, private;
alter function public.majlis_join_requests_list(uuid) security definer;
alter function public.majlis_join_requests_list(uuid) set search_path = public, private;
alter function public.majlis_poll_create(uuid, text, jsonb, boolean) security definer;
alter function public.majlis_poll_create(uuid, text, jsonb, boolean) set search_path = public, private;
alter function public.majlis_poll_vote(uuid, integer) security definer;
alter function public.majlis_poll_vote(uuid, integer) set search_path = public, private;
alter function public.majlis_poll_close(uuid) security definer;
alter function public.majlis_poll_close(uuid) set search_path = public, private;
alter function public.majlis_polls_list(uuid) security definer;
alter function public.majlis_polls_list(uuid) set search_path = public, private;
grant execute on function public.majlis_join_decide(uuid, uuid, boolean) to authenticated;
grant execute on function public.majlis_join_requests_list(uuid) to authenticated;
grant execute on function public.majlis_poll_create(uuid, text, jsonb, boolean) to authenticated;
grant execute on function public.majlis_poll_vote(uuid, integer) to authenticated;
grant execute on function public.majlis_poll_close(uuid) to authenticated;
grant execute on function public.majlis_polls_list(uuid) to authenticated;
