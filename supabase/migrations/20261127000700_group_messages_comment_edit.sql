alter table public.comments add column if not exists edited_at timestamptz;
alter table public.group_messages add column if not exists kind text;
alter table public.group_messages add column if not exists edited_at timestamptz;
drop policy if exists group_messages_read on public.group_messages;
drop policy if exists group_messages_insert on public.group_messages;
drop policy if exists group_messages_update_own on public.group_messages;
drop policy if exists group_messages_delete_own on public.group_messages;
create policy group_messages_read on public.group_messages for select to authenticated using (
  exists (select 1 from public.squads s join public.squad_members m on m.squad_id = s.id where s.conversation_id = group_messages.conversation_id and m.user_id = auth.uid()));
create policy group_messages_insert on public.group_messages for insert to authenticated with check (
  sender_id = auth.uid() and exists (select 1 from public.squads s join public.squad_members m on m.squad_id = s.id where s.conversation_id = group_messages.conversation_id and m.user_id = auth.uid()));
create policy group_messages_update_own on public.group_messages for update to authenticated using (sender_id = auth.uid()) with check (sender_id = auth.uid());
create policy group_messages_delete_own on public.group_messages for delete to authenticated using (sender_id = auth.uid());
notify pgrst, 'reload schema';
