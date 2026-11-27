create table if not exists public.founding_members (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  seq int not null unique,
  created_at timestamptz not null default now()
);
alter table public.founding_members enable row level security;
create policy founding_read on public.founding_members for select to authenticated using (true);

-- أول 100 حساب حقيقي: توثيق تلقائي (الأصفر ونس مميز) من غير مراجعة. حسابات الاختبار (mailinator و+wanastest) مش بتتحسب.
create or replace function public.grant_founding_badge() returns trigger language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare n int; em text;
begin
  select email into em from auth.users where id = new.id;
  if em is null or em ilike '%@mailinator.com' or em ilike '%+wanastest%' then return new; end if;
  perform pg_advisory_xact_lock(7010100);
  select count(*) into n from public.founding_members;
  if n >= 100 then return new; end if;
  insert into public.founding_members(user_id, seq) values (new.id, n + 1) on conflict do nothing;
  update public.profiles set is_verified = true, verification_tone = coalesce(verification_tone, 'yellow') where id = new.id and coalesce(is_verified,false) = false;
  return new;
end $$;
drop trigger if exists trg_founding_badge on public.profiles;
create trigger trg_founding_badge after insert on public.profiles for each row execute function public.grant_founding_badge();

-- backfill للحسابات الحالية بترتيب التسجيل
do $$ declare r record; n int; begin
  perform pg_advisory_xact_lock(7010100);
  for r in select p.id from public.profiles p join auth.users u on u.id = p.id
           where u.email not ilike '%@mailinator.com' and u.email not ilike '%+wanastest%' order by p.created_at, p.id loop
    select count(*) into n from public.founding_members; exit when n >= 100;
    insert into public.founding_members(user_id, seq) values (r.id, n+1) on conflict do nothing;
    update public.profiles set is_verified = true, verification_tone = case when id = '3211538b-839c-4118-b932-8a520becd40a' then 'red' else coalesce(verification_tone,'yellow') end where id = r.id;
  end loop;
end $$;

-- اختيار لون شارتي (للموثّقين بس)
create or replace function public.set_my_badge_tone(p_tone text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_tone not in ('red','orange','green','blue','yellow','purple','mint','sky','pink','black','white','rose','olive','teal','tan') then raise exception 'bad tone'; end if;
  update public.profiles set verification_tone = p_tone where id = auth.uid() and is_verified = true;
  if not found then raise exception 'not verified'; end if;
end $$;
revoke all on function public.set_my_badge_tone(text) from public, anon;
grant execute on function public.set_my_badge_tone(text) to authenticated;
