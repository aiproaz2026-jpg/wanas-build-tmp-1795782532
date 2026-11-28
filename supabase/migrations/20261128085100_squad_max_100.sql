-- الشلة: أقصى عدد 100 بدل 15
CREATE OR REPLACE FUNCTION public.create_squad(p_name text, p_emoji text, p_theme text, p_max integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid; v_code text; begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if length(trim(coalesce(p_name,''))) < 2 then raise exception 'اسم الشلّة قصير'; end if;
  loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text),1,8));
    exit when not exists (select 1 from squads where invite_code = v_code);
  end loop;
  insert into squads (name, emoji, theme, owner_id, inviter_id, max_members, invite_code)
  values (trim(p_name), coalesce(p_emoji,'🌙'), coalesce(p_theme,'masri'), auth.uid(), auth.uid(), greatest(2, least(coalesce(p_max,100), 100)), v_code)
  returning id into v_id;
  insert into squad_members (squad_id, user_id, role) values (v_id, auth.uid(), 'owner');
  return v_id;
end $function$

;
