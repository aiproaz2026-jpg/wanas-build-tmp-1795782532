insert into public.admins(user_id, role, note) values ('3211538b-839c-4118-b932-8a520becd40a','owner','مالك ونس') on conflict (user_id) do nothing;
update public.profiles set is_verified = true, verification_tone = 'red' where id = '3211538b-839c-4118-b932-8a520becd40a';

create or replace function public.review_verification(p_request uuid, p_approve boolean, p_tone text default 'yellow')
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.verification_requests;
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then raise exception 'not admin'; end if;
  select * into r from public.verification_requests where id = p_request;
  if r.id is null then raise exception 'request not found'; end if;
  update public.verification_requests set status = case when p_approve then 'approved' else 'rejected' end where id = p_request;
  if p_approve then
    update public.profiles set is_verified = true, verification_tone = coalesce(p_tone,'yellow') where id = r.user_id;
  end if;
end $$;
revoke all on function public.review_verification(uuid, boolean, text) from public, anon;
grant execute on function public.review_verification(uuid, boolean, text) to authenticated;
create policy verification_requests_admin_read on public.verification_requests for select to authenticated using (exists (select 1 from public.admins a where a.user_id = auth.uid()));
