-- تثبيت منشور في الملف الشخصي (واحد فقط لكل مستخدم يتحكم فيه التطبيق)
alter table public.posts add column if not exists pinned_at timestamptz;
create index if not exists posts_author_pinned_idx on public.posts (author_id, pinned_at desc nulls last);
