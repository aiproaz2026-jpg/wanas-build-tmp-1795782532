-- تعديل الرسائل: علامة وقت التعديل
alter table public.direct_messages add column if not exists edited_at timestamptz;
