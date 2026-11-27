insert into public.app_config (key, value) values ('story_retention_days', '7') on conflict (key) do nothing;

do $wanas$
declare j bigint;
begin
  select jobid into j from cron.job where jobname = 'wanas-purge-media' limit 1;
  if j is not null then perform cron.unschedule(j); end if;
  perform cron.schedule('wanas-purge-media', '0 3 * * *', $job$
    select net.http_post(
      url := 'https://jsahypfghttityckdkpu.supabase.co/functions/v1/purge-media',
      headers := jsonb_build_object('Content-Type','application/json',
        'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'wanas_push_drain_secret')),
      body := '{}'::jsonb, timeout_milliseconds := 20000);
  $job$);
end
$wanas$;
