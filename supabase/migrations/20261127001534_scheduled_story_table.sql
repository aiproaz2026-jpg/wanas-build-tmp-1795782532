-- Scheduled stories go to public.stories (the table the story screens read), with expires_at = publish time + duration_hours (6..48, default 24).
CREATE OR REPLACE FUNCTION public.publish_due_items()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.scheduled_items; rid uuid; n integer := 0;
begin
  for r in select * from public.scheduled_items where status = 'pending' and publish_at <= now() order by publish_at limit 50 for update skip locked loop
    begin
      if private.is_banned(r.user_id) then raise exception 'account banned'; end if;
      if r.kind = 'post' then
        insert into public.posts(author_id, user_id, body, media_url, media_type, audience, category, music, allow_comments, mentions)
        values (r.user_id, r.user_id, r.payload->>'body', r.payload->>'media_url', r.payload->>'media_type',
                coalesce(r.payload->>'audience','public'), r.payload->>'category', r.payload->'music',
                coalesce((r.payload->>'allow_comments')::boolean, true), r.payload->'mentions')
        returning id into rid;
      else
        insert into public.stories(user_id, media_url, media_type, caption, audience, expires_at, allow_in_video_tab, overlays, music)
        values (r.user_id, r.payload->>'media_url',
                case when r.payload->>'media_type' in ('image','video','audio') then r.payload->>'media_type' else 'video' end,
                coalesce(r.payload->>'caption',''), coalesce(r.payload->>'audience','public'),
                now() + make_interval(hours => greatest(6, least(48, coalesce(nullif(r.payload->>'duration_hours','')::int, 24)))),
                coalesce(r.payload->>'audience','public') = 'public', r.payload->'overlays', r.payload->'music')
        returning id into rid;
        if coalesce(r.payload->>'audience','') = 'specific' and jsonb_typeof(r.payload->'specific_ids') = 'array' then
          insert into public.story_audience_members(story_id, user_id)
            select rid, x::uuid from jsonb_array_elements_text(r.payload->'specific_ids') x on conflict do nothing;
        end if;
      end if;
      update public.scheduled_items set status = 'published', result_id = rid, published_at = now() where id = r.id;
      insert into public.notifications(recipient_id, actor_id, kind, payload)
        values (r.user_id, null, 'moderation', jsonb_build_object('title','اتنشر المجدول','body', case when r.kind='post' then 'منشورك المجدول اتنشر.' else 'ستوري المجدولة اتنشرت.' end));
      n := n + 1;
    exception when others then
      update public.scheduled_items set status = 'failed', error = left(sqlerrm, 200) where id = r.id;
    end;
  end loop;
  return n;
end $function$;
