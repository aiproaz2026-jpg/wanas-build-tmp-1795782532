-- delete one of my own stories (owner check inside) and report whether its media file is unused elsewhere
create or replace function public.delete_my_story(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_media text; v_shared boolean;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select media_url into v_media from public.stories where id = p_id and user_id = v_uid;
  if not found then raise exception 'not_owner'; end if;
  delete from public.story_views where story_id = p_id;
  delete from public.story_reactions where story_id = p_id;
  delete from public.story_comments where story_id = p_id;
  delete from public.story_mentions where story_id = p_id;
  delete from public.story_audience_members where story_id = p_id;
  delete from public.stories where id = p_id and user_id = v_uid;
  v_shared := exists(select 1 from public.stories where media_url = v_media)
    or exists(select 1 from public.posts where media_url = v_media)
    or exists(select 1 from public.wanas_highlight_items where media_url = v_media)
    or exists(select 1 from public.memory_capsules where media_url = v_media);
  return jsonb_build_object('ok', true, 'media', v_media, 'shared', v_shared);
end $$;
revoke all on function public.delete_my_story(uuid) from public, anon;
grant execute on function public.delete_my_story(uuid) to authenticated;
