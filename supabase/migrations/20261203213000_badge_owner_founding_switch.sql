-- صلاحيات الشارات على السيرفر (مش في الواجهة بس):
-- 1) المالك: يغيّر لأي شارة من الستة الأساسية (وأي لون) في أي وقت، من غير شرط توثيق مسبق.
-- 2) أول 100 حساب: يتنقّلوا بين الألوان المتاحة ليهم (التسعة غير الأساسية) في أي وقت، ومش قادرين على الستة الأساسية.
-- 3) باقي الحسابات: زي ما هو — لازم يكون موثّق، والستة الأساسية للمدفوع/المالك.
-- الحماية من الكتابة المباشرة على الأعمدة موجودة في trg_sec_profiles_guard (أي UPDATE من authenticated على
-- is_verified/verification_tone بيرمي 42501)، فالطريق الوحيد هو الدالة دي.

create or replace function public.set_my_badge_tone(p_tone text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  allowed constant text[] := array['red','orange','green','blue','yellow','purple','mint','sky','pink','black','white','rose','olive','teal','tan'];
  primary_tones constant text[] := array['red','orange','green','blue','yellow','purple'];
  uid uuid := auth.uid();
  v_owner boolean;
  v_founding boolean;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_tone is null or not (p_tone = any(allowed)) then
    raise exception 'bad tone';
  end if;

  v_owner := public.is_owner_admin(uid);
  v_founding := exists(select 1 from public.founding_members f where f.user_id = uid);

  -- 1) المالك: أي شارة، أي وقت
  if v_owner then
    update public.profiles set is_verified = true, verification_tone = p_tone where id = uid;
    return;
  end if;

  -- 2) أول 100: التسعة المتاحة ليهم بس، وتفعيل الشارة بيحصل أول مرة من غير مراجعة
  if v_founding then
    if p_tone = any(primary_tones) and not public.has_paid_tier(uid) then
      raise exception 'founding members can switch only between the free tones';
    end if;
    update public.profiles set is_verified = true, verification_tone = p_tone where id = uid;
    update public.founding_members set claimed_at = coalesce(claimed_at, now()) where user_id = uid;
    return;
  end if;

  -- 3) باقي الحسابات: زي الأول
  if p_tone = any(primary_tones) and not public.has_paid_tier(uid) then
    raise exception 'primary tone requires paid tier';
  end if;
  update public.profiles set verification_tone = p_tone where id = uid and is_verified = true;
  if not found then
    raise exception 'not verified';
  end if;
end $$;

revoke all on function public.set_my_badge_tone(text) from public, anon;
grant execute on function public.set_my_badge_tone(text) to authenticated;

-- claim_founding_badge بقى نفس منطق التنقّل، بس للاختيار الأول
create or replace function public.claim_founding_badge(p_tone text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_tone not in ('mint','sky','pink','black','white','rose','olive','teal','tan') then
    raise exception 'tone not allowed for free verification';
  end if;
  if not exists (select 1 from public.founding_members where user_id = auth.uid()) then
    raise exception 'not a founding member';
  end if;
  perform public.set_my_badge_tone(p_tone);
end $$;
revoke all on function public.claim_founding_badge(text) from public, anon;
grant execute on function public.claim_founding_badge(text) to authenticated;
