-- Stream B: squad album media goes to a private bucket readable only by squad members.
insert into storage.buckets (id, name, public) values ('squad-media', 'squad-media', false)
on conflict (id) do update set public = false;
drop policy if exists squad_media_insert on storage.objects;
create policy squad_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'squad-media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists squad_media_delete on storage.objects;
create policy squad_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'squad-media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists squad_media_select on storage.objects;
create policy squad_media_select on storage.objects for select to authenticated
  using (bucket_id = 'squad-media' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.group_messages g
               join public.squads s on s.conversation_id = g.conversation_id
               join public.squad_members m on m.squad_id = s.id
              where g.media_url in (storage.objects.name, 'squad-media/' || storage.objects.name)
                and m.user_id = auth.uid())
  ));
