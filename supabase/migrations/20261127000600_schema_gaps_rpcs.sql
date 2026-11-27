-- سدّ فجوات بين المخطط والتطبيق + الدوال (RPC) الناقصة: الشلّة، الكبسولة، طلبات الصداقة.
alter table public.squads add column if not exists max_members int not null default 15;
alter table public.squads add column if not exists invite_code text;
alter table public.squads add column if not exists conversation_id uuid default gen_random_uuid();
update public.squads set invite_code = upper(substr(md5(random()::text || id::text),1,8)) where invite_code is null;
create unique index if not exists squads_invite_code_key on public.squads(invite_code);
alter table public.squad_members add column if not exists joined_at timestamptz not null default now();
alter table public.squad_members add column if not exists muted boolean not null default false;
alter table public.majlis_members add column if not exists joined_at timestamptz not null default now();
alter table public.memory_capsules add column if not exists opened_at timestamptz;
alter table public.memory_capsules add column if not exists created_at timestamptz not null default now();
do $$ begin
  if (select data_type from information_schema.columns where table_schema='public' and table_name='memory_capsules' and column_name='remind_before_hours') = 'text' then
    alter table public.memory_capsules alter column remind_before_hours type numeric using nullif(remind_before_hours,'')::numeric;
  end if;
end $$;
alter table public.majlis_reports add column if not exists created_at timestamptz not null default now();
alter table public.notifications add column if not exists thank_card_id uuid;
alter table public.notifications add column if not exists title text;
alter table public.morning_questions add column if not exists question text;
alter table public.morning_questions add column if not exists theme text;
alter table public.wellbeing_settings add column if not exists enabled boolean not null default false;
alter table public.wellbeing_settings add column if not exists daily_limit_minutes int not null default 120;
alter table public.wellbeing_settings add column if not exists break_after_minutes int not null default 30;
alter table public.wellbeing_settings add column if not exists quiet_from text;
alter table public.wellbeing_settings add column if not exists quiet_to text;
alter table public.wellbeing_settings add column if not exists reminder_tone text default 'gentle';
do $$ begin
  if not exists (select 1 from pg_constraint where conname='wellbeing_settings_user_id_key') then
    begin alter table public.wellbeing_settings add constraint wellbeing_settings_user_id_key unique (user_id); exception when others then null; end;
  end if;
  if not exists (select 1 from pg_constraint where conname='squad_invites_squad_id_invitee_id_key') then
    begin alter table public.squad_invites add constraint squad_invites_squad_id_invitee_id_key unique (squad_id, invitee_id); exception when others then null; end;
  end if;
  if not exists (select 1 from pg_constraint where conname='squad_members_squad_id_user_id_key') then
    begin alter table public.squad_members add constraint squad_members_squad_id_user_id_key unique (squad_id, user_id); exception when others then null; end;
  end if;
end $$;

-- سياسة تعديل/حذف الشلّة للمالك (كانت على عمود غلط)
drop policy if exists squads_update on public.squads;
drop policy if exists squads_delete on public.squads;
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='squads' and cmd in ('UPDATE','DELETE','INSERT') loop
    execute format('drop policy %I on public.squads', p.policyname);
  end loop;
end $$;
create policy squads_owner_update on public.squads for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy squads_owner_delete on public.squads for delete to authenticated using (owner_id = auth.uid());
create policy squads_owner_insert on public.squads for insert to authenticated with check (owner_id = auth.uid());

create or replace function public.create_squad(p_name text, p_emoji text, p_theme text, p_max int)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_code text; begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if length(trim(coalesce(p_name,''))) < 2 then raise exception 'اسم الشلّة قصير'; end if;
  loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text),1,8));
    exit when not exists (select 1 from squads where invite_code = v_code);
  end loop;
  insert into squads (name, emoji, theme, owner_id, inviter_id, max_members, invite_code)
  values (trim(p_name), coalesce(p_emoji,'🌙'), coalesce(p_theme,'masri'), auth.uid(), auth.uid(), greatest(2, least(coalesce(p_max,15), 15)), v_code)
  returning id into v_id;
  insert into squad_members (squad_id, user_id, role) values (v_id, auth.uid(), 'owner');
  return v_id;
end $$;

create or replace function public.join_squad_by_code(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_squad squads%rowtype; v_count int; begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select * into v_squad from squads where invite_code = upper(trim(p_code));
  if not found then raise exception 'SQUAD_NOT_FOUND'; end if;
  if exists (select 1 from squad_members where squad_id = v_squad.id and user_id = auth.uid()) then return v_squad.id; end if;
  select count(*) into v_count from squad_members where squad_id = v_squad.id;
  if v_count >= v_squad.max_members then raise exception 'SQUAD_FULL'; end if;
  insert into squad_members (squad_id, user_id, role) values (v_squad.id, auth.uid(), 'member');
  return v_squad.id;
end $$;

create or replace function public.open_capsule(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v memory_capsules%rowtype; begin
  select * into v from memory_capsules where id = p_id;
  if not found then raise exception 'الكبسولة مش موجودة'; end if;
  if v.owner_id <> auth.uid() then raise exception 'مش كبسولتك'; end if;
  if v.open_at > now() then raise exception 'لسه ما جاش وقت فتحها'; end if;
  update memory_capsules set opened_at = coalesce(opened_at, now()) where id = p_id;
end $$;

create or replace function public.send_friend_request(p_to_user uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_me text := auth.uid()::text; v_to text := p_to_user::text; begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if p_to_user = auth.uid() then raise exception 'مينفعش تضيف نفسك'; end if;
  if exists (select 1 from friends where (user_a = v_me and user_b = v_to) or (user_a = v_to and user_b = v_me)) then raise exception 'انتوا أصدقاء بالفعل'; end if;
  select id into v_id from friend_requests where from_user = v_me and to_user = v_to and status = 'pending';
  if v_id is not null then return v_id; end if;
  insert into friend_requests (from_user, to_user, status) values (v_me, v_to, 'pending') returning id into v_id;
  insert into notifications (recipient_id, actor_id, kind) values (p_to_user, auth.uid(), 'friend_request');
  return v_id;
end $$;

create or replace function public.respond_friend_request(p_request_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare r friend_requests%rowtype; begin
  select * into r from friend_requests where id = p_request_id;
  if not found then raise exception 'الطلب مش موجود'; end if;
  if r.to_user <> auth.uid()::text then raise exception 'مش طلبك'; end if;
  if p_status not in ('accepted','declined') then raise exception 'حالة غير صحيحة'; end if;
  update friend_requests set status = p_status where id = p_request_id;
  if p_status = 'accepted' then
    insert into friends (user_a, user_b, status) values (r.from_user, r.to_user, 'accepted');
    insert into notifications (recipient_id, actor_id, kind) values (r.from_user::uuid, auth.uid(), 'friend_accepted');
  end if;
end $$;
revoke all on function public.create_squad(text,text,text,int), public.join_squad_by_code(text), public.open_capsule(uuid), public.send_friend_request(uuid), public.respond_friend_request(uuid,text) from public, anon;
grant execute on function public.create_squad(text,text,text,int), public.join_squad_by_code(text), public.open_capsule(uuid), public.send_friend_request(uuid), public.respond_friend_request(uuid,text) to authenticated;

insert into public.morning_questions (active_on, question, theme)
select to_char(d,'YYYY-MM-DD'), q, 'masri' from (values
 (current_date,'إيه أحلى حاجة حصلت لك امبارح؟'),
 (current_date+1,'مين أكتر شخص نفسك تشكره النهارده؟'),
 (current_date+2,'لو معاك ساعة فاضية، هتعمل بيها إيه؟'),
 (current_date+3,'إيه أول حاجة بتفكر فيها لما تصحى؟')) v(d,q)
where not exists (select 1 from public.morning_questions m where m.active_on = to_char(v.d,'YYYY-MM-DD'));
update public.morning_questions set question = 'إيه أحلى حاجة حصلت لك امبارح؟' where question is null;
notify pgrst, 'reload schema';
