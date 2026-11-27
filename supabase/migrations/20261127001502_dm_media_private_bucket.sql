-- Stream B: DM media goes to a PRIVATE bucket (dm-media). Posts/stories stay in the public chat-media bucket.
-- New DM media_url values are stored as 'dm-media/<uid>/<file>'. Legacy DM files stay in chat-media.
insert into storage.buckets (id, name, public) values ('dm-media', 'dm-media', false)
on conflict (id) do update set public = false;

drop policy if exists dm_media_insert on storage.objects;
create policy dm_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'dm-media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists dm_media_delete on storage.objects;
create policy dm_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'dm-media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists dm_media_select on storage.objects;
create policy dm_media_select on storage.objects for select to authenticated
  using (bucket_id = 'dm-media' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.direct_messages d
               where d.media_url in (storage.objects.name, 'dm-media/' || storage.objects.name)
                 and (d.sender_id = auth.uid() or d.recipient_id = auth.uid()))
  ));
