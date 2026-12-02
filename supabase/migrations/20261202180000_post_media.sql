-- منشور بوسائط متعددة (كاروسيل) — 1.0.21
-- عمود واحد جديد على posts: مصفوفة عناصر {url, type, w?, h?, dur?}
-- media_url / media_type القديمة بتفضل زي ما هي (أول عنصر) عشان أي نسخة قديمة أو شاشة ما اتحدّثتش تفضل شغالة.
alter table public.posts add column if not exists media jsonb;

comment on column public.posts.media is 'قائمة وسائط المنشور بالترتيب: [{"url":..., "type":"image|video", "w":..,"h":..,"dur":..}]. أول عنصر متكرر في media_url/media_type.';

-- فهرس خفيف للبحث عن المنشورات اللي فيها أكتر من عنصر (اختياري، للتحليلات)
create index if not exists posts_media_multi_idx on public.posts ((jsonb_array_length(coalesce(media, '[]'::jsonb))))
  where media is not null;
