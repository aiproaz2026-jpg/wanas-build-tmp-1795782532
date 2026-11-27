-- الألوان الأساسية الستة (red, orange, green, blue, yellow, purple) للمالك/المدفوع فقط. أول 100 يوثّقوا بالتسعة التانية (مجانًا).
create or replace function public.is_owner_admin(p_uid uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists(select 1 from public.admins a where a.user_id = p_uid)
$$;
create or replace function public.grant_founding_badge() returns trigger language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare n int; em text;
begin
  select email into em from auth.users where id = new.id;
  if em is null or em ilike '%@mailinator.com' or em ilike '%+wanastest%' then return new; end if;
  perform pg_advisory_xact_lock(7010100);
  select count(*) into n from public.founding_members;
  if n >= 100 then return new; end if;
  insert into public.founding_members(user_id, seq) values (new.id, n + 1) on conflict do nothing;
  update public.profiles set is_verified = true, verification_tone = coalesce(nullif(verification_tone,''), 'sky') where id = new.id and coalesce(is_verified,false) = false;
  return new;
end $$;
create or replace function public.set_my_badge_tone(p_tone text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_tone not in ('red','orange','green','blue','yellow','purple','mint','sky','pink','black','white','rose','olive','teal','tan') then raise exception 'bad tone'; end if;
  if p_tone in ('red','orange','green','blue','yellow','purple') and not public.is_owner_admin(auth.uid()) then raise exception 'primary tone is owner-only'; end if;
  update public.profiles set verification_tone = p_tone where id = auth.uid() and is_verified = true;
  if not found then raise exception 'not verified'; end if;
end $$;
-- أي مستخدم عادي (مش مالك) عنده لون أساسي يتحوّل لـ sky
update public.profiles p set verification_tone = 'sky' where verification_tone in ('red','orange','green','blue','yellow','purple') and not exists (select 1 from public.admins a where a.user_id = p.id);
