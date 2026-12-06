-- ============================================================================
-- chat-media: قفل القراءة العامة + قراءة المالك فقط من العميل
-- التاريخ: 2026-12-06
-- مين يطبّقها: بعد build جديد فيه media-sign(action:"sign") و lib/media.ts الجديد
--              ومتأكدين منه على الجهاز. التطبيق مشروط بالترتيب ده.
-- ============================================================================

-- 1) البكت يبقى خاص (ده اللي بيقفل التسريب: 44 ملف كانوا بيتحمّلوا بدون تسجيل دخول)
update storage.buckets set public = false where id = 'chat-media';

-- 2) نشيل سياسة القراءة المفتوحة لأي مستخدم مسجّل
drop policy if exists chat_media_public_read on storage.objects;

-- 3) العميل يقرأ ملفات مجلده هو بس (رفع/معاينة قبل النشر/ميديا الذكاء الاصطناعي بتاعته).
--    أي قراءة لميديا حد تاني بتيجي من دالة media-sign بعد فحص الرؤية.
drop policy if exists chat_media_owner_read on storage.objects;
create policy chat_media_owner_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'chat-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- سياسات الرفع/التعديل/الحذف (chat_media_owner_insert/update/delete) زي ما هي.

-- ============================================================================
-- 4) الروابط العامة الكاملة المحفوظة في القاعدة تتحوّل لمسارات عادية
--    (وإلا هتفضل مكسورة بعد القفل: 6 صفوف في ai_chats و7 في ai_jobs)
--    التطبيق بيعرض الميديا الموقّعة من المسار (signedMediaUrl / prefetchMedia).
-- ============================================================================
update public.ai_chats
   set messages = replace(
         messages::text,
         'https://jsahypfghttityckdkpu.supabase.co/storage/v1/object/public/chat-media/',
         ''
       )::jsonb
 where messages::text like '%https://jsahypfghttityckdkpu.supabase.co/storage/v1/object/public/chat-media/%';

update public.ai_jobs
   set result = replace(
         result::text,
         'https://jsahypfghttityckdkpu.supabase.co/storage/v1/object/public/chat-media/',
         ''
       )::jsonb
 where result::text like '%https://jsahypfghttityckdkpu.supabase.co/storage/v1/object/public/chat-media/%';

update public.ai_jobs
   set context = replace(
         context::text,
         'https://jsahypfghttityckdkpu.supabase.co/storage/v1/object/public/chat-media/',
         ''
       )::jsonb
 where context::text like '%https://jsahypfghttityckdkpu.supabase.co/storage/v1/object/public/chat-media/%';

-- ============================================================================
-- 5) (اختياري، بعد موافقة) حذف الملفات اللي مفيش أي صف بيشاور عليها: 16 ملف / 9.4 MB
--    شوف القائمة في تقرير الجرد. متشغّلهاش غير بعد ما الـbuild الجديد يتأكد.
-- ============================================================================
-- delete from storage.objects where bucket_id = 'chat-media' and name in ( ... 16 اسم ... );

-- ============================================================================
-- للتراجع (لو احتجنا نرجع بسرعة): update storage.buckets set public = true where id = 'chat-media';
-- ============================================================================
