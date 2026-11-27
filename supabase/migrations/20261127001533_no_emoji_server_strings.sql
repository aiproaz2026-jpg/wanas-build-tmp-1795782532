-- Remove emoji used as icons from server-generated texts (notifications, push labels, moderation notice). Icons are drawn client-side.
CREATE OR REPLACE FUNCTION public.wanas_award_weekly_medals()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  ws text := to_char(date_trunc('week', now()), 'YYYY-MM-DD');
  since timestamptz := date_trunc('week', now());
  uid uuid;
  awarded integer := 0;
begin
  -- نجم الأسبوع: أكتر واحد نشر بوستات الأسبوع
  select p.author_id into uid
  from public.posts p
  where p.created_at >= since and p.deleted_at is null and p.author_id is not null
  group by p.author_id
  order by count(*) desc, max(p.created_at) desc
  limit 1;
  if uid is not null then
    insert into public.medals (user_id, medal, week_start)
    values (uid, 'star_of_week', ws)
    on conflict do nothing;
    awarded := awarded + 1;
  end if;

  -- المجلس الذهبي: صاحب المجلس اللي جمع أكتر حضور الأسبوع
  select r.host_id into uid
  from public.majlis_rooms r
  join public.majlis_members m on m.room_id = r.id
  where r.created_at >= since
  group by r.host_id
  order by count(distinct m.user_id) desc
  limit 1;
  if uid is not null then
    insert into public.medals (user_id, medal, week_start)
    values (uid, 'golden_council', ws)
    on conflict do nothing;
    awarded := awarded + 1;
  end if;

  -- الونيس: أكتر واحد كلّم ناس مختلفة في الخاص الأسبوع
  select d.sender_id into uid
  from public.direct_messages d
  where d.created_at >= since
  group by d.sender_id
  order by count(distinct d.recipient_id) desc
  limit 1;
  if uid is not null then
    insert into public.medals (user_id, medal, week_start)
    values (uid, 'friendly', ws)
    on conflict do nothing;
    awarded := awarded + 1;

    -- إشعار لصاحب الوسام (بيروح له Push من push-drain)
    insert into public.notifications (recipient_id, kind, payload)
    values (
      uid,
      'medal',
      jsonb_build_object('title', 'وسام الأسبوع وصل', 'body', 'انت الونيس بتاع الأسبوع ده — كلّمك ناس كتير.')
    );
  end if;

  return awarded;
end;
$function$;

CREATE OR REPLACE FUNCTION public.wanas_morning_alerts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  inserted integer := 0;
begin
  with active as (
    select distinct p.author_id as uid
    from public.posts p
    where p.created_at >= now() - interval '14 days' and p.author_id is not null
    union
    select distinct d.sender_id
    from public.direct_messages d
    where d.created_at >= now() - interval '14 days' and d.sender_id is not null
  ),
  fresh as (
    insert into public.notifications (recipient_id, kind, payload)
    select a.uid,
           'morning',
           jsonb_build_object(
             'title', 'ونسة الصباح',
             'body', 'سؤال النهاردة مستنيك — قول رأيك في سطر واحد.'
           )
    from active a
    where not exists (
      select 1 from public.notifications n
      where n.recipient_id = a.uid
        and n.kind = 'morning'
        and n.created_at >= date_trunc('day', now())
    )
    returning 1
  )
  select count(*) into inserted from fresh;
  return inserted;
end;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_push_for_dm()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  st text; held boolean := false; has_req boolean; first_dm boolean;
  uname text; preview text; ttl text;
begin
  if new.deleted_at is not null or new.recipient_id is null or new.sender_id = new.recipient_id then return new; end if;
  if exists (select 1 from public.blocks b where (b.blocker_id = new.recipient_id and b.blocked_id = new.sender_id)
                                              or (b.blocker_id = new.sender_id and b.blocked_id = new.recipient_id)) then return new; end if;
  if exists (select 1 from public.muted_users m where m.muter_id = new.recipient_id and m.muted_user_id = new.sender_id and (m.muted_until is null or m.muted_until > now())) then return new; end if;

  select r.status, true into st, has_req from public.message_requests r where r.sender_id = new.sender_id and r.recipient_id = new.recipient_id;
  if coalesce(has_req, false) and st is distinct from 'accepted' then
    if st = 'declined' then return new; end if;
    held := true;
    select count(*) = 1 into first_dm from public.direct_messages d where d.sender_id = new.sender_id and d.recipient_id = new.recipient_id;
    if not first_dm then return new; end if; -- held: only one generic push for the whole request
  end if;

  select coalesce(nullif(p.display_name, ''), p.username, 'ونس') into uname from public.profiles p where p.id = new.sender_id;
  preview := case
    when coalesce(new.media_type, '') like 'audio%' or new.media_type = 'voice' then 'رسالة صوتية'
    when coalesce(new.media_type, '') like 'image%' then 'صورة'
    when coalesce(new.media_type, '') like 'video%' then 'فيديو'
    when new.viewed_once then 'رسالة تُشاهد مرة واحدة'
    else left(coalesce(new.body, ''), 80) end;
  ttl := coalesce(uname, 'ونس');
  if held then ttl := 'ونس'; preview := 'طلب رسالة جديد'; end if;

  insert into public.push_dispatch (user_id, token, title, body, data, status)
  select new.recipient_id, t.token, ttl, preview,
         jsonb_build_object('kind', case when held then 'message_request' else 'dm' end, 'sender_id', new.sender_id, 'message_id', new.id), 'pending'
    from public.push_tokens t
   where coalesce(t.user_id, t.recipient_id) = new.recipient_id and t.token like 'ExponentPushToken[%';
  return new;
exception when others then
  return new; -- a push problem must never block sending a message
end $function$;

CREATE OR REPLACE FUNCTION public.enqueue_push_for_group_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare uname text; gname text; preview text; sq uuid;
begin
  if new.deleted_at is not null or coalesce(new.kind, 'text') in ('system', 'join', 'leave') then return new; end if;
  select s.id, s.name into sq, gname from public.squads s where s.conversation_id = new.conversation_id limit 1;
  if sq is null then return new; end if;
  select coalesce(nullif(p.display_name, ''), p.username, 'ونس') into uname from public.profiles p where p.id = new.sender_id;
  preview := case
    when coalesce(new.media_type, '') like 'audio%' or new.media_type = 'voice' then 'رسالة صوتية'
    when coalesce(new.media_type, '') like 'image%' then 'صورة'
    when coalesce(new.media_type, '') like 'video%' then 'فيديو'
    else left(coalesce(new.body, ''), 80) end;
  insert into public.push_dispatch (user_id, token, title, body, data, status)
  select m.user_id, t.token, coalesce(gname, 'الشلة'), coalesce(uname, '') || ': ' || preview,
         jsonb_build_object('kind', 'group', 'squad_id', sq, 'sender_id', new.sender_id, 'message_id', new.id), 'pending'
    from public.squad_members m
    join public.push_tokens t on coalesce(t.user_id, t.recipient_id) = m.user_id and t.token like 'ExponentPushToken[%'
   where m.squad_id = sq and m.user_id is not null and m.user_id <> new.sender_id
     and coalesce(m.muted, false) = false
     and not exists (select 1 from public.blocks b where (b.blocker_id = m.user_id and b.blocked_id = new.sender_id))
     and not exists (select 1 from public.muted_users mu where mu.muter_id = m.user_id and mu.muted_user_id = new.sender_id);
  return new;
exception when others then
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.notify_on_comment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare post_author uuid; parent_author uuid; label text; pl jsonb;
begin
  label := case when new.audio_path is not null then 'تعليق صوتي'
                when new.gif_url is not null then 'GIF' when new.sticker_url is not null then 'ملصق'
                when new.image_url is not null then 'صورة' when new.video_url is not null then 'فيديو'
                else left(coalesce(new.body, ''), 120) end;
  pl := jsonb_build_object('post_id', new.post_id, 'comment_id', new.id, 'text', label, 'audio', new.audio_path is not null);
  select author_id into post_author from public.posts where id = new.post_id;
  if new.parent_id is not null then select author_id into parent_author from public.comments where id = new.parent_id; end if;
  if parent_author is not null and parent_author <> new.author_id
     and not exists (select 1 from public.muted_users m where m.muter_id = parent_author and m.muted_user_id = new.author_id)
     and not exists (select 1 from public.blocks b where b.blocker_id = parent_author and b.blocked_id = new.author_id) then
    insert into public.notifications (recipient_id, actor_id, kind, post_id, payload) values (parent_author, new.author_id, 'reply', new.post_id, pl);
  end if;
  if post_author is not null and post_author <> new.author_id and post_author is distinct from parent_author
     and not exists (select 1 from public.muted_users m where m.muter_id = post_author and m.muted_user_id = new.author_id)
     and not exists (select 1 from public.blocks b where b.blocker_id = post_author and b.blocked_id = new.author_id) then
    insert into public.notifications (recipient_id, actor_id, kind, post_id, payload) values (post_author, new.author_id, 'comment', new.post_id, pl);
  end if;
  return new;
exception when others then
  return new; -- never block a comment because of a notification problem
end $function$;

CREATE OR REPLACE FUNCTION private.mod_before()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare txt text; who uuid; hit record; hide boolean; until_ timestamptz;
begin
  if current_setting('wanas.mod_skip', true) = '1' then return new; end if;
  who := coalesce(nullif(to_jsonb(new)->>'author_id','')::uuid, nullif(to_jsonb(new)->>'sender_id','')::uuid);
  if who is not null and tg_op = 'INSERT' then
    select until into until_ from public.user_restrictions where user_id = who and until > now();
    if until_ is not null then raise exception 'account_restricted' using errcode = '42501', hint = 'الكتابة موقوفة مؤقتًا لحد ' || to_char(until_, 'YYYY-MM-DD HH24:MI'); end if;
  end if;
  txt := new.body;
  if txt is null or length(txt) < 2 then return new; end if;
  if tg_op = 'UPDATE' and old.body is not distinct from new.body then return new; end if;
  select * into hit from private.mod_scan(txt);
  if not found then return new; end if;
  hide := hit.severity = 2 and tg_table_name in ('posts','comments','majlis_messages');
  insert into private.mod_hits(table_name, row_id, severity, term, author_id, original, hidden)
    values (tg_table_name, new.id, hit.severity, hit.term, who, case when hide then txt else null end, hide)
    on conflict (table_name, row_id) do update set severity = excluded.severity, term = excluded.term, original = excluded.original, hidden = excluded.hidden, reported = false, created_at = now();
  if hide then new.body := 'المحتوى ده اتخبّى لحد مراجعة الإشراف'; end if;
  return new;
end $function$;

