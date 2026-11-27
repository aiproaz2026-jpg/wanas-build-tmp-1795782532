alter table public.profiles add column if not exists voice_path text;
alter table public.profiles add column if not exists field_privacy jsonb not null default '{}'::jsonb;
