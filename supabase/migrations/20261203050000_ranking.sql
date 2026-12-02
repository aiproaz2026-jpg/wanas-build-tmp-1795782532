-- W5 ranking (prefix 20261203050): personalized ranking for feed / clips / explore + people suggestions.
-- Read-only RPCs. They return ordered ids + score + reason; the client then fetches the rows it already knows how to render.
-- rank_posts is SECURITY INVOKER on purpose: the posts RLS (audience, blocks, locked accounts, hide-from-person) stays in force.
-- Idempotent.

create index if not exists posts_ranking_created_idx on public.posts (created_at desc) where deleted_at is null;

-- post_views has a deny-all select policy, so the caller's own seen list goes through this tiny definer helper.
create or replace function public.my_seen_posts() returns setof uuid
language sql stable security definer set search_path = public as $$
  select post_id from (
    select post_id from post_views
    where viewer_id = auth.uid() and last_at > now() - interval '30 days'
    order by last_at desc
    limit 1000
  ) t
$$;
revoke all on function public.my_seen_posts() from public, anon;
grant execute on function public.my_seen_posts() to authenticated;

create or replace function public.rank_posts(
  p_surface text default 'feed',
  p_limit int default 30,
  p_offset int default 0,
  p_category text default null,
  p_seed int default 0
) returns table(post_id uuid, score double precision, reason text)
language plpgsql stable security invoker set search_path = public as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  v_surface text := case when p_surface in ('feed','clips','explore') then p_surface else 'feed' end;
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_days int; v_half double precision;
begin
  v_days := case v_surface when 'feed' then 14 when 'explore' then 30 else 60 end;
  v_half := case v_surface when 'feed' then 24 when 'explore' then 48 else 96 end;
  return query
  with cand as (
    select p.id, p.author_id, p.body, p.media_type, p.category, p.created_at,
           coalesce(p.likes_count,0)::double precision l,
           coalesce(p.comments_count,0)::double precision c,
           coalesce(p.views_count,0)::double precision v
    from posts p
    where p.deleted_at is null and p.archived_at is null
      and (p.expires_at is null or p.expires_at > now())
      and p.created_at > now() - make_interval(days => v_days)
      and (v_surface <> 'clips' or p.media_type like 'video%')
      and (p_category is null or p.category = p_category)
      and not exists (select 1 from post_prefs pp where pp.user_id = me and pp.post_id = p.id and pp.kind in ('not_interested','muted'))
    order by p.created_at desc
    limit 600
  ),
  fol as (
    select f.followed_id from follows f
    where f.follower_id = me and coalesce(to_jsonb(f)->>'status','accepted') <> 'pending'
  ),
  eng as (
    select post_id pid, 1.0 w from post_reactions where user_id = me
    union all select post_id, 2.0 from comments where author_id = me and created_at > now() - interval '60 days'
    union all select post_id, 3.0 from saves where user_id = me
    union all select s, 1.0 from my_seen_posts() s
  ),
  eng_posts as (
    select p.author_id, p.category, e.w from eng e join posts p on p.id = e.pid where p.author_id <> me
  ),
  aff_author as (select author_id, sum(w) a from eng_posts group by 1),
  aff_cat as (select category, sum(w) a from eng_posts where category is not null group by 1),
  interests as (
    select lower(trim(x)) i from profiles pr,
      jsonb_array_elements_text(case when jsonb_typeof(pr.interests) = 'array' then pr.interests else '[]'::jsonb end) x
    where pr.id = me and length(trim(x)) > 1
  ),
  seen as (select s pid from my_seen_posts() s),
  liked_pref as (select pp.post_id from post_prefs pp where pp.user_id = me and pp.kind = 'interested'),
  f as (
    select c.*,
      extract(epoch from (now() - c.created_at)) / 3600.0 age_h,
      pr.created_at author_since,
      exists (select 1 from fol where fol.followed_id = c.author_id) is_follow,
      coalesce((select a from aff_author aa where aa.author_id = c.author_id), 0) aff_a,
      coalesce((select a from aff_cat ac where ac.category = c.category), 0) aff_c,
      exists (select 1 from interests i where strpos(lower(coalesce(c.body,'')), i.i) > 0 or lower(coalesce(c.category,'')) = i.i) interest_hit,
      exists (select 1 from seen s where s.pid = c.id) is_seen,
      exists (select 1 from liked_pref lp where lp.post_id = c.id) is_pref,
      case when length(trim(coalesce(c.body,''))) >= 8
        then row_number() over (partition by c.author_id, md5(lower(trim(c.body))) order by c.created_at) else 1 end dup_n,
      count(*) over (partition by c.author_id, date_trunc('hour', c.created_at)) burst_n
    from cand c left join profiles pr on pr.id = c.author_id
  ),
  s1 as (
    select f.*,
      power(0.5, f.age_h / v_half) fresh,
      least(1.5, ln(1 + f.l + 2*f.c + 0.05*f.v) / ln(51)) pop,
      least(1.0, (f.l + 2*f.c) / (f.v + 10.0)) rate
    from f
  ),
  s2 as (
    select s1.*,
      (case when is_follow then (case when v_surface = 'explore' then -0.3 else 1.0 end) else 0 end)
        + 0.7 * least(1.5, ln(1 + aff_a)) + 0.4 * least(1.0, ln(1 + aff_c))
        + (case when interest_hit then 0.5 else 0 end)
        + (case when author_id = me and v_surface = 'feed' then 0.3 else 0 end) rel,
      power(0.6, greatest(0, burst_n - 3))
        * (case when dup_n > 1 then 0.3 else 1.0 end)
        * (case when l > 3*v + 20 then 0.35 else 1.0 end)
        * (case when author_since > now() - interval '1 day' and not is_follow and aff_a = 0 and l + c = 0 then 0.7 else 1.0 end) spam
    from s1
  ),
  s3 as (
    select s2.*,
      greatest(0.0, 0.45*pop + 0.35*rate + rel)
        * (0.2 + 0.8 * greatest(fresh, 0.05))
        * spam
        * (case when is_seen and author_id <> me then (case when v_surface = 'clips' then 0.5 else 0.35 end) else 1.0 end)
        * (case when is_pref then 1.3 else 1.0 end)
        * (1 + 0.06 * ((abs(hashtext(id::text || p_seed::text)::bigint) % 1000) / 1000.0 - 0.5)) s
    from s2
  ),
  s4 as (
    select s3.*, s * power(0.6, (row_number() over (partition by author_id order by s desc, id) - 1)) fin
    from s3
  )
  select s4.id, s4.fin::double precision,
    (case when s4.is_follow and v_surface <> 'explore' then 'follow'
          when s4.aff_a > 0 then 'affinity'
          when s4.interest_hit then 'interest'
          when v_surface = 'explore' then 'discover'
          when s4.pop > 0.5 then 'popular'
          else 'fresh' end)::text
  from s4
  order by s4.fin desc, s4.created_at desc, s4.id
  offset v_offset limit v_limit;
end $$;
revoke all on function public.rank_posts(text,int,int,text,int) from public, anon;
grant execute on function public.rank_posts(text,int,int,text,int) to authenticated;

-- Suggested people for explore: mutual follows, shared interests, recent activity, follows-you. Excludes me, followed, blocked.
create or replace function public.rank_people(p_limit int default 8, p_seed int default 0)
returns table(person_id uuid, score double precision, reason text)
language plpgsql stable security invoker set search_path = public as $$
#variable_conflict use_column
declare me uuid := auth.uid(); v_limit int := least(greatest(coalesce(p_limit, 8), 1), 50);
begin
  return query
  with mine as (
    select lower(trim(x)) i from profiles pr,
      jsonb_array_elements_text(case when jsonb_typeof(pr.interests) = 'array' then pr.interests else '[]'::jsonb end) x
    where pr.id = me
  ),
  cand as (
    select pr.id, pr.created_at, coalesce(pr.is_verified,false) ver,
      (select count(*) from jsonb_array_elements_text(case when jsonb_typeof(pr.interests) = 'array' then pr.interests else '[]'::jsonb end) y
         where lower(trim(y)) in (select i from mine)) shared,
      (select count(*) from follows f1 join follows f2 on f2.follower_id = f1.followed_id and f2.followed_id = pr.id
         where f1.follower_id = me) mutual,
      exists (select 1 from follows f3 where f3.follower_id = pr.id and f3.followed_id = me) follows_me,
      (select count(*) from posts p where p.author_id = pr.id and p.deleted_at is null and p.created_at > now() - interval '14 days') recent
    from profiles pr
    where pr.id <> coalesce(me, '00000000-0000-0000-0000-000000000000'::uuid)
      and not exists (select 1 from follows f where f.follower_id = me and f.followed_id = pr.id)
      and not exists (select 1 from follow_requests fr where fr.requester_id = me and fr.target_id = pr.id)
      and not exists (select 1 from blocks b where (b.blocker_id = me and b.blocked_id = pr.id) or (b.blocker_id = pr.id and b.blocked_id = me))
    order by pr.created_at desc
    limit 2000
  )
  select c.id,
    (0.9 * least(3, c.mutual) + 0.6 * least(3, c.shared) + (case when c.follows_me then 1.2 else 0 end)
     + 0.5 * least(1.0, ln(1 + c.recent) / ln(11)) + (case when c.ver then 0.2 else 0 end)
     + 0.05 * ((abs(hashtext(c.id::text || p_seed::text)::bigint) % 1000) / 1000.0))::double precision,
    (case when c.follows_me then 'follows_you' when c.mutual > 0 then 'mutual' when c.shared > 0 then 'interest'
          when c.recent > 0 then 'active' else 'new' end)::text
  from cand c
  order by 2 desc, c.created_at desc, c.id
  limit v_limit;
end $$;
revoke all on function public.rank_people(int,int) from public, anon;
grant execute on function public.rank_people(int,int) to authenticated;
