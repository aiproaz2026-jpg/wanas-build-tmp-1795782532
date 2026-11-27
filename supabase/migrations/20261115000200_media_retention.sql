insert into public.app_config (key, value) values ('story_retention_days', '7') on conflict (key) do nothing;

do $wanas$
declare j bigint;
begin
  -- القصص والأبرز ما بتتمسحش تلقائيًا (قرار المالك): مفيش جدولة، ولو فيه وظيفة قديمة بنلغيها.
  for j in select jobid from cron.job where jobname = 'wanas-purge-media' loop
    perform cron.unschedule(j);
  end loop;
end
$wanas$;
