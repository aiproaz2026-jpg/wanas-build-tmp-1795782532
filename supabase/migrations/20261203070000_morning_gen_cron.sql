-- ونسة الصباح: سؤال جديد كل يوم أوتوماتيك، بيتولّد من مزوّد الذكاء المجاني قبل ما الناس تصحى.
-- محاولة أساسية ٥:٣٠ صباح القاهرة (٢:٣٠ UTC) + محاولة تانية ٧ صباحًا لو الأولى فشلت.
-- مفيش أي حذف أو مسح: لو التوليد فشل، التطبيق بيفضل يعرض آخر سؤال محفوظ (getTodayQuestion بيرجع لأقرب سؤال سابق).
do $wanas$
declare existing_job_id bigint;
begin
  for existing_job_id in select jobid from cron.job where jobname in ('wanas-morning-gen', 'wanas-morning-gen-retry') loop
    perform cron.unschedule(existing_job_id);
  end loop;

  perform cron.schedule(
    'wanas-morning-gen',
    '30 2 * * *',
    $job$
      select net.http_post(
        url := 'https://jsahypfghttityckdkpu.supabase.co/functions/v1/morning-gen',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-push-secret', (
            select decrypted_secret
              from vault.decrypted_secrets
             where name = 'wanas_push_drain_secret'
          )
        ),
        body := jsonb_build_object('days', 4),
        timeout_milliseconds := 25000
      );
    $job$
  );

  perform cron.schedule(
    'wanas-morning-gen-retry',
    '0 4 * * *',
    $job$
      select net.http_post(
        url := 'https://jsahypfghttityckdkpu.supabase.co/functions/v1/morning-gen',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-push-secret', (
            select decrypted_secret
              from vault.decrypted_secrets
             where name = 'wanas_push_drain_secret'
          )
        ),
        body := jsonb_build_object('days', 4),
        timeout_milliseconds := 25000
      );
    $job$
  );
end;
$wanas$;
