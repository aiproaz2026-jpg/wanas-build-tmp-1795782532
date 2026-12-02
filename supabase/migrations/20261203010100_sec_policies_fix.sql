-- Live attack harness findings (sec_attack_e2e.py): three over-permissive policies. Idempotent.
-- 1. notifications: "notif_insert_auth" (WITH CHECK true) let any user forge a notification as anyone; notif_insert_guard (actor is null or me, not blocked) stays.
drop policy if exists "notif_insert_auth" on public.notifications;
-- 2. withdraw_requests: users could insert/update/delete their own rows directly (e.g. insert status 'paid'). The app only SELECTs; request_withdrawal() is SECURITY DEFINER.
drop policy if exists "withdraw_requests_own_insert" on public.withdraw_requests;
drop policy if exists "withdraw_requests_own_update" on public.withdraw_requests;
drop policy if exists "withdraw_requests_own_delete" on public.withdraw_requests;
-- 3. verification_requests: "verification_requests_read" (USING true) exposed every user's request reason/link. Own-read and admin-read policies stay.
drop policy if exists "verification_requests_read" on public.verification_requests;
