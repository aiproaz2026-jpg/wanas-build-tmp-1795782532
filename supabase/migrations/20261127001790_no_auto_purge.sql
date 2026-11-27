-- المالك قرّر: القصص والأبرز ما بتتمسحش تلقائيًا. بنضمن إن مفيش وظيفة purge وتفضل كده.
do $wanas$
declare j bigint;
begin
  for j in select jobid from cron.job where jobname = 'wanas-purge-media' loop
    perform cron.unschedule(j);
  end loop;
end
$wanas$;
