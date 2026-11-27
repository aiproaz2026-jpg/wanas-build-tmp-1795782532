-- WANAS — إنفاذ الإشراف: حظر فعلي + صلاحيات الأدمن على المحتوى + تأسيس أول مالك
-- آمن للتشغيل أكثر من مرة (idempotent).

-- 1) جدول الحظر: صف واحد لكل مستخدم محظور، مع مدة اختيارية
create table if not exists public.user_bans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  banned_by uuid references auth.users(id) on delete set null,
  reason text,
  banned_at timestamptz not null default now(),
  expires_at timestamptz
);

create or replace function private.is_banned(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_bans b
    where b.user_id = uid
      and (b.expires_at is null or b.expires_at > now())
  );
$$;

revoke all on function private.is_banned(uuid) from public;
grant execute on function private.is_banned(uuid) to authenticated;

alter table public.user_bans enable row level security;

drop policy if exists user_bans_read on public.user_bans;
create policy user_bans_read on public.user_bans
  for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin((select auth.uid())));

drop policy if exists user_bans_admin_write on public.user_bans;
create policy user_bans_admin_write on public.user_bans
  for all to authenticated
  using (private.is_admin((select auth.uid())))
  with check (private.is_admin((select auth.uid())));

grant select, insert, update, delete on public.user_bans to authenticated;

-- 2) منع الكتابة من الحساب المحظور (الحظر بيتنفذ في القاعدة نفسها)
create or replace function public.wanas_block_banned_writes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if private.is_banned(auth.uid()) then
    raise exception 'account_banned' using errcode = '42501', hint = 'الحساب محظور من الإشراف';
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['posts', 'comments', 'stories', 'direct_messages', 'group_messages', 'majlis_messages']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists wanas_block_banned_writes on public.%I', t);
      execute format('create trigger wanas_block_banned_writes before insert on public.%I for each row execute function public.wanas_block_banned_writes()', t);
    end if;
  end loop;
end $$;

-- 3) صلاحيات الأدمن على المحتوى: إخفاء/استرجاع/تغيير حالة البلاغ
drop policy if exists posts_admin_update on public.posts;
create policy posts_admin_update on public.posts
  for update to authenticated
  using (private.is_admin((select auth.uid())))
  with check (private.is_admin((select auth.uid())));

drop policy if exists comments_admin_update on public.comments;
create policy comments_admin_update on public.comments
  for update to authenticated
  using (private.is_admin((select auth.uid())))
  with check (private.is_admin((select auth.uid())));

drop policy if exists content_reports_admin_update on public.content_reports;
create policy content_reports_admin_update on public.content_reports
  for update to authenticated
  using (private.is_admin((select auth.uid())))
  with check (private.is_admin((select auth.uid())));

do $$
begin
  if to_regclass('public.majlis_reports') is not null then
    execute 'drop policy if exists majlis_reports_admin_update on public.majlis_reports';
    execute 'create policy majlis_reports_admin_update on public.majlis_reports for update to authenticated using (private.is_admin((select auth.uid()))) with check (private.is_admin((select auth.uid())))';
  end if;
end $$;

-- 4) تأسيس أول مالك للوحة الإشراف: مرة واحدة فقط، وببريد المالك المعروف
create or replace function public.claim_moderation_owner()
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  em text;
begin
  if uid is null then
    return false;
  end if;
  if exists (select 1 from public.admins) then
    return false;
  end if;
  select lower(u.email) into em from auth.users u where u.id = uid;
  if em is null or em not in ('abdallahzohair2001@gmail.com', 'aiproaz2026@gmail.com') then
    return false;
  end if;
  insert into public.admins (user_id, role, note)
  values (uid, 'owner', 'أول مالك — تأسيس لوحة الإشراف')
  on conflict (user_id) do nothing;
  return true;
end;
$$;

revoke all on function public.claim_moderation_owner() from public;
grant execute on function public.claim_moderation_owner() to authenticated;
