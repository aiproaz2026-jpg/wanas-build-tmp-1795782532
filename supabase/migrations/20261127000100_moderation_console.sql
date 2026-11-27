-- WANAS — لوحة الإشراف: أدوار الإدارة + سجل التدقيق + صلاحية قراءة البلاغات
-- يُشغَّل مرة واحدة من Supabase → SQL Editor (أو من Management API).
-- آمن للتشغيل أكثر من مرة (idempotent).

-- 1) جدول الإدارة: مين عنده صلاحية يراجع البلاغات
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'moderator' check (role in ('owner', 'moderator')),
  note text,
  created_at timestamptz not null default now()
);

-- 2) سجل التدقيق: كل إجراء إشرافي بيتسجل ومش بيتعدل ولا بيتمسح
create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('dismiss', 'hide_content', 'restore_content', 'warn_user', 'ban_user', 'unban_user', 'note')),
  target_type text not null check (target_type in ('post', 'comment', 'message', 'story', 'council', 'page', 'user', 'report')),
  target_id uuid,
  report_source text check (report_source in ('content_reports', 'majlis_reports')),
  report_id uuid,
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists moderation_actions_created_idx on public.moderation_actions (created_at desc);
create index if not exists moderation_actions_target_idx on public.moderation_actions (target_type, target_id);

-- 3) دالة فحص الأدمن (security definer عشان تقرأ الجدول من غير ما تفتحه للجميع)
create or replace function private.is_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.admins a where a.user_id = uid);
$$;

revoke all on function private.is_admin(uuid) from public;
grant execute on function private.is_admin(uuid) to authenticated;

-- 4) RLS: الأدمن بس يقدر يقرأ جدول الإدارة والسجل، والإدخال في السجل باسمه هو
alter table public.admins enable row level security;
alter table public.moderation_actions enable row level security;

drop policy if exists admins_read_self on public.admins;
create policy admins_read_self on public.admins
  for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin((select auth.uid())));

drop policy if exists moderation_actions_read on public.moderation_actions;
create policy moderation_actions_read on public.moderation_actions
  for select to authenticated
  using (private.is_admin((select auth.uid())));

drop policy if exists moderation_actions_insert on public.moderation_actions;
create policy moderation_actions_insert on public.moderation_actions
  for insert to authenticated
  with check (private.is_admin((select auth.uid())) and admin_id = (select auth.uid()));

-- السجل ما بيتعدلش ولا بيتمسح من التطبيق (مفيش سياسات update/delete).

-- 5) صلاحية قراءة البلاغات للأدمن.
--    ملاحظة: الجدولان موجودان بالفعل من نسخة المطوّر السابق؛ هنا بنضيف سياسة قراءة للأدمن فقط
--    من غير ما نلمس أي عمود أو سياسة موجودة.
do $$
begin
  if to_regclass('public.content_reports') is not null then
    execute 'drop policy if exists content_reports_admin_read on public.content_reports';
    execute 'create policy content_reports_admin_read on public.content_reports for select to authenticated using (private.is_admin((select auth.uid())))';
  end if;
  if to_regclass('public.majlis_reports') is not null then
    execute 'drop policy if exists majlis_reports_admin_read on public.majlis_reports';
    execute 'create policy majlis_reports_admin_read on public.majlis_reports for select to authenticated using (private.is_admin((select auth.uid())))';
  end if;
end $$;

-- 6) أول أدمن: غيّر البريد لبريد صاحب المشروع قبل التشغيل، أو شغّل السطر بعد التسجيل.
-- insert into public.admins (user_id, role, note)
-- select id, 'owner', 'صاحب المشروع' from auth.users where email = 'PUT-OWNER-EMAIL-HERE'
-- on conflict (user_id) do nothing;
