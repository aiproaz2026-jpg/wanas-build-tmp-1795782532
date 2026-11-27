-- Stream E: ريميكس ونس (طلب موافقة + إعدادات صاحب الفيديو + استثناء لكل فيديو)
-- القاعدة: مفيش ريميكس من غير موافقة صاحب الفيديو (إلا لو فعّل الموافقة التلقائية أو سمح للفيديو نفسه).

create table if not exists public.remix_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  allow boolean not null default true,
  auto_approve boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.remix_settings enable row level security;
drop policy if exists remix_settings_own on public.remix_settings;
create policy remix_settings_own on public.remix_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.remix_requests (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','declined','canceled')),
  note text,
  created_at timestamptz not null default now(),
  responded_at timestamptz
);

create unique index if not exists remix_requests_open_uniq
  on public.remix_requests (post_id, requester_id) where status in ('pending','approved');
create index if not exists remix_requests_owner_idx on public.remix_requests (owner_id, status, created_at desc);
create index if not exists remix_requests_requester_idx on public.remix_requests (requester_id, created_at desc);

alter table public.remix_requests enable row level security;
drop policy if exists remix_requests_read on public.remix_requests;
create policy remix_requests_read on public.remix_requests for select to authenticated
  using (requester_id = auth.uid() or owner_id = auth.uid());

-- إعداداتي (بترجع الافتراضي لو مفيش صف)
create or replace function public.remix_settings_get() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_allow boolean := true; v_auto boolean := false;
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول'; end if;
  select allow, auto_approve into v_allow, v_auto from public.remix_settings where user_id = auth.uid();
  return jsonb_build_object('allow', coalesce(v_allow, true), 'auto_approve', coalesce(v_auto, false));
end $$;
grant execute on function public.remix_settings_get() to authenticated;

create or replace function public.remix_settings_set(p_allow boolean, p_auto boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول'; end if;
  insert into public.remix_settings(user_id, allow, auto_approve, updated_at)
  values (auth.uid(), coalesce(p_allow, true), coalesce(p_auto, false), now())
  on conflict (user_id) do update set allow = excluded.allow, auto_approve = excluded.auto_approve, updated_at = now();
  return jsonb_build_object('allow', coalesce(p_allow, true), 'auto_approve', coalesce(p_auto, false));
end $$;
grant execute on function public.remix_settings_set(boolean, boolean) to authenticated;

-- حالة الريميكس بالنسبة للمستخدم الحالي على فيديو معيّن
create or replace function public.remix_status(p_post uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_author uuid; v_music jsonb; v_allow boolean := true; v_auto boolean := false;
        v_override text; v_status text;
begin
  if v_uid is null then return jsonb_build_object('status','anon'); end if;
  select author_id, coalesce(music,'{}'::jsonb) into v_author, v_music from public.posts where id = p_post and deleted_at is null;
  if v_author is null then return jsonb_build_object('status','missing'); end if;
  if v_author = v_uid then return jsonb_build_object('status','self'); end if;
  select allow, auto_approve into v_allow, v_auto from public.remix_settings where user_id = v_author;
  v_allow := coalesce(v_allow, true); v_auto := coalesce(v_auto, false);
  v_override := nullif(v_music->>'rmx','');
  select status into v_status from public.remix_requests where post_id = p_post and requester_id = v_uid and status in ('pending','approved') limit 1;
  if v_status is not null then
    return jsonb_build_object('status', v_status, 'override', v_override, 'allow', v_allow, 'auto_approve', v_auto);
  end if;
  if v_override = 'deny' or (v_override is null and not v_allow) then
    return jsonb_build_object('status','disabled', 'override', v_override, 'allow', v_allow, 'auto_approve', v_auto);
  end if;
  return jsonb_build_object('status','none', 'override', v_override, 'allow', v_allow, 'auto_approve', v_auto);
end $$;
grant execute on function public.remix_status(uuid) to authenticated;

-- طلب ريميكس: بينشئ طلب pending، أو بيوافق فورًا لو صاحب الفيديو سمح للفيديو/فعّل الموافقة التلقائية
create or replace function public.request_remix(p_post uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_author uuid; v_music jsonb; v_allow boolean := true; v_auto boolean := false;
        v_override text; v_existing record; v_id uuid;
begin
  if v_uid is null then raise exception 'سجّل دخولك الأول'; end if;
  select author_id, coalesce(music,'{}'::jsonb) into v_author, v_music from public.posts where id = p_post and deleted_at is null;
  if v_author is null then return jsonb_build_object('status','missing'); end if;
  if v_author = v_uid then return jsonb_build_object('status','self'); end if;
  if exists (select 1 from public.blocks b where (b.blocker_id = v_uid and b.blocked_id = v_author) or (b.blocker_id = v_author and b.blocked_id = v_uid)) then
    return jsonb_build_object('status','blocked');
  end if;
  select allow, auto_approve into v_allow, v_auto from public.remix_settings where user_id = v_author;
  v_allow := coalesce(v_allow, true); v_auto := coalesce(v_auto, false);
  v_override := nullif(v_music->>'rmx','');

  select id, status into v_existing from public.remix_requests
   where post_id = p_post and requester_id = v_uid and status in ('pending','approved') limit 1;
  if found then return jsonb_build_object('status', v_existing.status, 'request', v_existing.id); end if;

  if v_override = 'deny' or (v_override is null and not v_allow) then
    return jsonb_build_object('status','disabled');
  end if;

  if v_override = 'allow' or v_auto then
    insert into public.remix_requests(post_id, owner_id, requester_id, status, responded_at)
    values (p_post, v_author, v_uid, 'approved', now()) returning id into v_id;
    insert into public.notifications(recipient_id, actor_id, kind, payload)
    values (v_author, v_uid, 'remix_auto', jsonb_build_object('post', p_post, 'request', v_id));
    return jsonb_build_object('status','approved', 'request', v_id, 'auto', true);
  end if;

  insert into public.remix_requests(post_id, owner_id, requester_id)
  values (p_post, v_author, v_uid) returning id into v_id;
  insert into public.notifications(recipient_id, actor_id, kind, payload)
  values (v_author, v_uid, 'remix_request', jsonb_build_object('post', p_post, 'request', v_id));
  return jsonb_build_object('status','pending', 'request', v_id);
end $$;
grant execute on function public.request_remix(uuid) to authenticated;

-- موافقة/رفض صاحب الفيديو
create or replace function public.respond_remix(p_request uuid, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_r public.remix_requests;
begin
  if v_uid is null then raise exception 'سجّل دخولك الأول'; end if;
  select * into v_r from public.remix_requests where id = p_request;
  if v_r.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_r.owner_id <> v_uid then return jsonb_build_object('ok', false, 'error', 'not_owner'); end if;
  if v_r.status <> 'pending' then return jsonb_build_object('ok', true, 'status', v_r.status); end if;
  update public.remix_requests
     set status = case when coalesce(p_approve, false) then 'approved' else 'declined' end,
         responded_at = now()
   where id = p_request;
  insert into public.notifications(recipient_id, actor_id, kind, payload)
  values (v_r.requester_id, v_uid,
          case when coalesce(p_approve, false) then 'remix_approved' else 'remix_declined' end,
          jsonb_build_object('post', v_r.post_id, 'request', v_r.id));
  return jsonb_build_object('ok', true, 'status', case when coalesce(p_approve, false) then 'approved' else 'declined' end);
end $$;
grant execute on function public.respond_remix(uuid, boolean) to authenticated;

-- استثناء لكل فيديو: صاحب المنشور بس (يستخدم patch_post_music بـ {rmx:'allow'|'deny'|null})
-- مفيش دالة إضافية مطلوبة، لكن بنسجّل فهرس للبحث في الريميكسات.
create index if not exists posts_remix_of_idx on public.posts ((music->>'remix_of')) where music ? 'remix_of';
