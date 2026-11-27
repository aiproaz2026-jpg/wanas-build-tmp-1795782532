-- Change profile/cover atomically, optionally as a titled post that can start hidden from the profile.
create or replace function public.set_profile_image(
  p_kind text, p_path text, p_media text default null, p_title text default null,
  p_as_post boolean default false, p_hide_profile boolean default false, p_audience text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t text; aud text; pid uuid; da text; m jsonb;
begin
  if me is null then raise exception 'auth' using errcode = '42501'; end if;
  if p_kind not in ('avatar','cover') then raise exception 'bad kind' using errcode = '22023'; end if;
  if coalesce(trim(p_path),'') = '' then raise exception 'no image' using errcode = '22023'; end if;
  perform set_config('wanas.rpc','1',true);
  if p_kind = 'avatar' then update public.profiles set avatar_url = p_path where id = me;
  else update public.profiles set cover_url = p_path where id = me; end if;
  if not p_as_post then return null; end if;
  select default_audience into da from public.profiles where id = me;
  aud := coalesce(p_audience, da, 'public');
  if aud not in ('public','friends','me') then aud := 'public'; end if;
  t := left(trim(coalesce(p_title,'')), 120);
  if t = '' then t := case when p_kind = 'avatar' then 'غيّر صورته الشخصية' else 'غيّر صورة الغلاف' end; end if;
  m := jsonb_build_object('profile_change', p_kind);
  if p_hide_profile then m := m || '{"hidden_profile":true}'::jsonb; end if;
  insert into public.posts(author_id, body, title, media_url, media_type, audience, music)
  values (me, t, t, coalesce(nullif(p_media,''), p_path), 'image', aud, m) returning id into pid;
  return pid;
end $$;
revoke all on function public.set_profile_image(text,text,text,text,boolean,boolean,text) from public, anon;
grant execute on function public.set_profile_image(text,text,text,text,boolean,boolean,text) to authenticated;
