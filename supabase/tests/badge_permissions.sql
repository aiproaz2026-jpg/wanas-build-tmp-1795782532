-- اختبار صلاحيات الشارات — بيتنفّذ جوّه معاملة واحدة وبيترجع (rollback) فمابيسيبش أي أثر في قاعدة البيانات.
-- التشغيل: bash scripts/badge_perms_test.sh   (محتاج SUPABASE_ACCESS_TOKEN في البيئة)
--
-- الحالات:
--  1) المالك وهو غير موثّق يختار الأحمر  → ينجح ويتوثّق
--  2) المالك يغيّر لبنفسجي في أي وقت      → ينجح
--  3) أول 100 (غير مالك) يختار mint       → ينجح ويتوثّق ويتعلّم claimed_at
--  4) أول 100 يغيّر لـ teal               → ينجح (تنقّل مش اختيار لمرة واحدة)
--  5) أول 100 يحاول الأحمر               → مرفوض من السيرفر
--  6) حساب عادي غير موثّق يحاول mint      → مرفوض ('not verified')
--  7) كتابة مباشرة على العمود من التطبيق  → مرفوضة (42501 protected_column)
begin;

create temp table res(step text, ok boolean, note text) on commit drop;

do $$
declare
  owner_id  uuid := '3211538b-839c-4118-b932-8a520becd40a';
  found_id  uuid := '8540f464-8468-4fc4-b3d8-28966b65fcdb';
  plain_id  uuid := 'd07e29d9-ea64-4fcd-b483-7da8d227d63d';
  v text; ver boolean; msg text;
begin
  -- ===== 1) المالك غير موثّق يختار الأحمر =====
  update public.profiles set is_verified = false, verification_tone = null where id = owner_id;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  perform public.set_my_badge_tone('red');
  select verification_tone, is_verified into v, ver from public.profiles where id = owner_id;
  insert into res values ('1 owner picks red while unverified', (v = 'red' and ver), coalesce(v, '-'));

  -- ===== 2) المالك يغيّر لبنفسجي في أي وقت =====
  perform public.set_my_badge_tone('purple');
  select verification_tone into v from public.profiles where id = owner_id;
  insert into res values ('2 owner switches to purple', (v = 'purple'), coalesce(v, '-'));

  -- ===== 3) أول 100 يختار mint =====
  update public.profiles set is_verified = false, verification_tone = null where id = found_id;
  update public.founding_members set claimed_at = null where user_id = found_id;
  perform set_config('request.jwt.claims', json_build_object('sub', found_id, 'role', 'authenticated')::text, true);
  perform public.set_my_badge_tone('mint');
  select verification_tone, is_verified into v, ver from public.profiles where id = found_id;
  insert into res values ('3 founding picks mint', (v = 'mint' and ver and exists(select 1 from public.founding_members where user_id = found_id and claimed_at is not null)), coalesce(v, '-'));

  -- ===== 4) أول 100 يتنقّل لـ teal =====
  perform public.set_my_badge_tone('teal');
  select verification_tone into v from public.profiles where id = found_id;
  insert into res values ('4 founding switches to teal', (v = 'teal'), coalesce(v, '-'));

  -- ===== 5) أول 100 يحاول الأحمر =====
  begin
    perform public.set_my_badge_tone('red');
    insert into res values ('5 founding blocked from red', false, 'server allowed it!');
  exception when others then
    get stacked diagnostics msg = message_text;
    select verification_tone into v from public.profiles where id = found_id;
    insert into res values ('5 founding blocked from red', (msg like 'founding members%' and v = 'teal'), msg || ' / tone=' || coalesce(v, '-'));
  end;

  -- ===== 6) حساب عادي غير موثّق =====
  delete from public.founding_members where user_id = plain_id;
  update public.profiles set is_verified = false, verification_tone = null where id = plain_id;
  perform set_config('request.jwt.claims', json_build_object('sub', plain_id, 'role', 'authenticated')::text, true);
  begin
    perform public.set_my_badge_tone('mint');
    insert into res values ('6 plain unverified blocked', false, 'server allowed it!');
  exception when others then
    get stacked diagnostics msg = message_text;
    insert into res values ('6 plain unverified blocked', (msg = 'not verified'), msg);
  end;
end $$;

-- ===== 7) كتابة مباشرة على العمود من دور التطبيق =====
do $$
declare msg text; allowed boolean := false;
begin
  execute 'set local role authenticated';
  begin
    update public.profiles set verification_tone = 'red', is_verified = true
      where id = 'd07e29d9-ea64-4fcd-b483-7da8d227d63d';
    allowed := true;
  exception when others then
    get stacked diagnostics msg = message_text;
  end;
  execute 'reset role';
  insert into res values ('7 direct column write blocked', (not allowed and coalesce(msg, '') like 'protected_column:%'), coalesce(msg, '-'));
end $$;

select step, ok, note from res order by step;
rollback;
