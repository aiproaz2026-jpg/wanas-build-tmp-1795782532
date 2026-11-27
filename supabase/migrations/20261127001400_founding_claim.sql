-- رقم التسجيل خاص: كل واحد يشوف صفّه بس.
drop policy if exists founding_read on public.founding_members;
create policy founding_read on public.founding_members for select to authenticated using (user_id = auth.uid());
alter table public.founding_members add column if not exists claimed_at timestamptz;

-- أول 100: نسجّل الرقم ونبعت إشعار خاص. التوثيق مش تلقائي: المستخدم يختار لونه ويدوس "وثّق".
create or replace function public.grant_founding_badge() returns trigger language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare n int; em text;
begin
  select email into em from auth.users where id = new.id;
  if em is null or em ilike '%@mailinator.com' or em ilike '%+wanastest%' then return new; end if;
  perform pg_advisory_xact_lock(7010100);
  select count(*) into n from public.founding_members;
  if n >= 100 then return new; end if;
  insert into public.founding_members(user_id, seq) values (new.id, n + 1) on conflict do nothing;
  insert into public.notifications(recipient_id, actor_id, kind, payload)
    values (new.id, null, 'founding_verify', jsonb_build_object('seq', n + 1, 'text', 'تقدر توثّق حسابك لأنك من أول 100 مستخدم. إنت المستخدم رقم #' || (n + 1)));
  return new;
end $$;

create or replace function public.claim_founding_badge(p_tone text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_tone not in ('mint','sky','pink','black','white','rose','olive','teal','tan') then raise exception 'tone not allowed for free verification'; end if;
  if not exists (select 1 from public.founding_members where user_id = auth.uid()) then raise exception 'not a founding member'; end if;
  update public.profiles set is_verified = true, verification_tone = p_tone where id = auth.uid();
  update public.founding_members set claimed_at = now() where user_id = auth.uid();
end $$;
revoke all on function public.claim_founding_badge(text) from public, anon;
grant execute on function public.claim_founding_badge(text) to authenticated;

-- الاشتراك المدفوع (تصميم بدون معالجة دفع): طلب + موافقة المالك يفتح الألوان الستة.
create table if not exists public.subscriptions(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan text not null check (plan in ('monthly','yearly')),
  status text not null default 'pending' check (status in ('pending','active','rejected','expired')),
  note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  ends_at timestamptz
);
alter table public.subscriptions enable row level security;
create policy subs_own_read on public.subscriptions for select to authenticated using (user_id = auth.uid() or public.is_owner_admin(auth.uid()));
create policy subs_own_ins on public.subscriptions for insert to authenticated with check (user_id = auth.uid() and status = 'pending');
create or replace function public.decide_subscription(p_id uuid, p_approve boolean) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare s record;
begin
  if not public.is_owner_admin(auth.uid()) then raise exception 'owner only'; end if;
  select * into s from public.subscriptions where id = p_id and status = 'pending';
  if not found then raise exception 'not pending'; end if;
  update public.subscriptions set status = case when p_approve then 'active' else 'rejected' end, decided_at = now(),
    ends_at = case when p_approve then now() + (case s.plan when 'yearly' then interval '365 days' else interval '30 days' end) end where id = p_id;
end $$;
grant execute on function public.decide_subscription(uuid, boolean) to authenticated;
create or replace function public.has_paid_tier(p_uid uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_owner_admin(p_uid) or exists(select 1 from public.subscriptions where user_id = p_uid and status = 'active' and ends_at > now())
$$;
-- اللون الأساسي لمالك أو مشترك فقط
create or replace function public.set_my_badge_tone(p_tone text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_tone not in ('red','orange','green','blue','yellow','purple','mint','sky','pink','black','white','rose','olive','teal','tan') then raise exception 'bad tone'; end if;
  if p_tone in ('red','orange','green','blue','yellow','purple') and not public.has_paid_tier(auth.uid()) then raise exception 'primary tone requires paid tier'; end if;
  update public.profiles set verification_tone = p_tone where id = auth.uid() and is_verified = true;
  if not found then raise exception 'not verified'; end if;
end $$;
