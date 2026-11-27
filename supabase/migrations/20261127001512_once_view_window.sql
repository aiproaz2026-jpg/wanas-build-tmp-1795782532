-- View-once: display window (10/15/30/60s) starts when the recipient opens; unopened ones expire after 7 days.
alter table public.direct_messages add column if not exists view_seconds int check (view_seconds is null or view_seconds in (10,15,30,60));
drop policy if exists dm_media_select on storage.objects;
create policy dm_media_select on storage.objects for select to authenticated
  using (bucket_id = 'dm-media' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.direct_messages d
               where d.media_url in (storage.objects.name, 'dm-media/' || storage.objects.name)
                 and (d.sender_id = auth.uid() or d.recipient_id = auth.uid())
                 and not (d.recipient_id = auth.uid() and d.viewed_once and (
                      (d.viewed_at is not null and d.viewed_at + (coalesce(d.view_seconds,60) + 10) * interval '1 second' < now())
                   or (d.viewed_at is null and d.created_at + interval '7 days' < now())))
    )
  ));
