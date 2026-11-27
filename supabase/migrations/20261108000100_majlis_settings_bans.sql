-- إعدادات الغرفة (نوع الدخول/سياسة الكلام/التعليقات/التفاعلات/الحد الأقصى/القفل...) + الوسوم
alter table public.majlis_rooms add column if not exists settings jsonb not null default '{}'::jsonb;

-- المحظورون من الغرفة
create table if not exists public.majlis_bans (
  room_id uuid not null references public.majlis_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  banned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
alter table public.majlis_bans enable row level security;

create or replace function private.is_room_staff(p_room uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.majlis_rooms r where r.id = p_room and r.host_id = p_user)
      or exists (select 1 from public.majlis_members m where m.room_id = p_room and m.user_id = p_user and m.role = 'moderator' and m.left_at is null);
$$;

drop policy if exists majlis_bans_read on public.majlis_bans;
create policy majlis_bans_read on public.majlis_bans for select to authenticated
  using (user_id = auth.uid() or private.is_room_staff(room_id, auth.uid()));
drop policy if exists majlis_bans_write on public.majlis_bans;
create policy majlis_bans_write on public.majlis_bans for insert to authenticated
  with check (private.is_room_staff(room_id, auth.uid()));
drop policy if exists majlis_bans_delete on public.majlis_bans;
create policy majlis_bans_delete on public.majlis_bans for delete to authenticated
  using (private.is_room_staff(room_id, auth.uid()));
grant select, insert, delete on public.majlis_bans to authenticated;
