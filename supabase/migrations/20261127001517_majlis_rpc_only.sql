-- Apply when the shipped client uses the majlis RPCs for every members write (no direct UPDATE anymore).
drop policy if exists majlis_members_upd on public.majlis_members;
