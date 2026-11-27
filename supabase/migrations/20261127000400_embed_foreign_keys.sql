-- العلاقات (foreign keys) اللي واجهة التطبيق بتعتمد عليها في الـembeds (profiles!posts_author_id_fkey ... إلخ).
-- من غيرها PostgREST بيرجّع PGRST200 والرئيسية بتظهر «تعذّر تحميل الموجز».
-- NOT VALID: بتتفرض على أي صف جديد، ومبتعملش فحص على الصفوف القديمة.
do $$
declare
  r record;
begin
  for r in select * from (values
    ('posts','author_id','profiles','id'),
    ('stories','user_id','profiles','id'),
    ('comments','author_id','profiles','id'),
    ('medals','user_id','profiles','id'),
    ('follows','followed_id','profiles','id'),
    ('follows','follower_id','profiles','id'),
    ('profile_visits','visitor_id','profiles','id'),
    ('memory_capsules','owner_id','profiles','id'),
    ('squad_members','user_id','profiles','id'),
    ('squad_members','squad_id','squads','id'),
    ('squad_invites','squad_id','squads','id'),
    ('thank_cards','sender_id','profiles','id'),
    ('morning_answers','user_id','profiles','id'),
    ('morning_cheers','answer_id','morning_answers','id')
  ) as t(tbl, col, reftbl, refcol)
  loop
    if not exists (select 1 from pg_constraint where conname = r.tbl || '_' || r.col || '_fkey' and connamespace = 'public'::regnamespace) then
      execute format('alter table public.%I add constraint %I foreign key (%I) references public.%I(%I) on delete cascade not valid',
        r.tbl, r.tbl || '_' || r.col || '_fkey', r.col, r.reftbl, r.refcol);
    end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
