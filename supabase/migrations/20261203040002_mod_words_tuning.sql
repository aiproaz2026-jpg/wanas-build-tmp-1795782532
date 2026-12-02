-- W4: ضبط قائمة الكلمات + ربط الفحص النصي بنفس سلّم الحظر.
--   severity 3 = كراهية/تهديد صريح (high): إخفاء + مخالفة + سلّم الحظر 3/14/30 ثم مراجعة بشرية
--   severity 2 = شتيمة (medium): إخفاء من غير حظر + إشعار + اعتراض
--   severity 1 = إساءة خفيفة: بلاغ تلقائي بس، المحتوى يفضل ظاهر
-- الفحص النصي على المنشورات والتعليقات ورسائل المجلس العام. الرسائل الخاصة ما بتتفحصش.
alter table private.mod_terms drop constraint if exists mod_terms_severity_check;
alter table private.mod_terms add constraint mod_terms_severity_check check (severity in (1,2,3));

-- 1) كراهية/تهديد -> 3
insert into private.mod_terms(term, severity)
select private.mod_norm(t), 3 from unnest(array[
 'nigger','faggot','kike','kys','kill yourself','i will kill you','ill kill you',
 'هقتلك','هقتلكم','هدبحك','هدبحكم','هفرمك','هموتك','روح انتحر','اقتل نفسك','موت نفسك','يا كافر يا نجس'
]) t on conflict (term) do update set severity = 3;

-- 2) تنظيف: شتيمة عامة تفضل 2، وكلمات بتتلخبط مع كلام عادي تتنزّل لـ 1 (إبلاغ بس من غير إخفاء)
update private.mod_terms set severity = 1 where term in (private.mod_norm('وسخه'));
delete from private.mod_terms where term in (private.mod_norm('كس ام'), private.mod_norm('wtf you bitch'));

insert into private.mod_terms(term, severity)
select private.mod_norm(t), 2 from unnest(array[
 'نيك','ينيك','هنيكك','متناكه','متناكين','عاهره','ديوث','قواد','كسم','كسختك','كس ام امك','كسامك','ابن ستين كلب','ولاد الوسخه','بنت الشرموطه','ولاد الشرموطه',
 'بنت المتناكه','بنت الكلب','طيزك','زبك','زبري','خرا','خره',
 'kosomak','ksomak','sharmoot','sharmota','sharmouta','metnak','mtnak','3ars','manyak','pussy','motherfuckers','bitches','assholes','cocksucker','jerkoff'
]) t on conflict (term) do nothing;
insert into private.mod_terms(term, severity)
select private.mod_norm(t), 1 from unnest(array['متخلف','اهبل','معفن','فاشل','اخرس','shutup','loser']) t on conflict (term) do nothing;

-- 3) mod_before: الإخفاء من severity 2 وفوق
create or replace function private.mod_before() returns trigger language plpgsql security definer set search_path = '' as $$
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
  hide := hit.severity >= 2 and tg_table_name in ('posts','comments','majlis_messages');
  insert into private.mod_hits(table_name, row_id, severity, term, author_id, original, hidden)
    values (tg_table_name, new.id, hit.severity, hit.term, who, case when hide then txt else null end, hide)
    on conflict (table_name, row_id) do update set severity = excluded.severity, term = excluded.term, original = excluded.original, hidden = excluded.hidden, reported = false, created_at = now();
  if hide then new.body := '⚠️ المحتوى ده اتخبّى لحد مراجعة الإشراف'; end if;
  return new;
end $$;

-- 4) mod_after: بلاغ تلقائي + (severity 3 = مخالفة وحظر بالسلّم) + (severity 2 = إخفاء بس) + حالة اعتراض للمنشورات
create or replace function private.mod_after() returns trigger language plpgsql security definer set search_path = '' as $$
declare h private.mod_hits; rsn text; cid uuid; st text;
begin
  if current_setting('wanas.mod_skip', true) = '1' then return null; end if;
  select * into h from private.mod_hits where table_name = tg_table_name and row_id = new.id and not reported;
  if not found then return null; end if;
  rsn := '[تلقائي] ' || case when h.severity = 3 then 'كراهية أو تهديد' when h.severity = 2 then 'ألفاظ مسيئة' else 'إساءة محتملة' end || ' (' || tg_table_name || ' ' || new.id || ')' || case when h.hidden then ' - المحتوى مخفي بانتظار المراجعة' else ' - تم التبليغ فقط' end;
  if tg_table_name = 'majlis_messages' then
    insert into public.majlis_reports(reporter_id, room_id, reason) values (null, new.room_id, rsn);
  else
    insert into public.content_reports(reporter_id, reported_user_id, post_id, comment_id, kind, reason)
      values (null, h.author_id, case when tg_table_name = 'posts' then new.id end, case when tg_table_name = 'comments' then new.id end, 'auto_' || tg_table_name, rsn);
  end if;
  update private.mod_hits set reported = true where table_name = tg_table_name and row_id = new.id;
  if h.hidden and h.author_id is not null then
    if tg_table_name = 'posts' then
      insert into public.mod_cases(kind, content_id, author_id, source, state, confidence, category, scanned_at)
        values ('post', new.id, h.author_id, 'text', 'hidden', case when h.severity = 3 then 'high' else 'medium' end, 'text', now())
        on conflict (kind, content_id, source) do update set state = 'hidden', confidence = excluded.confidence, scanned_at = now(), appeal_state = 'none', decided_at = null
        returning id into cid;
    end if;
    st := private.mod_punish(h.author_id, cid, h.severity = 3, tg_table_name, new.id);
    if cid is not null then update public.mod_cases set state = st where id = cid; end if;
  end if;
  return null;
end $$;
