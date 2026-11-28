-- الحدود الصحية: الافتراضي بدون حد (0) وبدون تذكير
alter table public.wellbeing_settings alter column daily_limit_minutes set default 0;
alter table public.wellbeing_settings alter column enabled set default false;
