# W1 security audit (branch sec-backend, migration 20261203010000_sec_audit.sql)

Method: static review of all 104 migrations + wanas_run_in_supabase.sql (62 tables, 199 functions, 195 SECURITY DEFINER),
all 10 edge functions, storage policies, client pre-login code paths. Plus 3 anon-only probes against the live API
(read/deny only, nothing created; see "Live baseline"). Base tables (profiles, posts, comments, messages...) are NOT in the migrations
(inferred rebuild), so their policies could not be reviewed from source: run the live checks below.

## Findings and fixes
| # | Sev | Finding | Fix | Status |
|---|-----|---------|-----|--------|
| 1 | High | `share` edge fn reads with the service key and rendered ANY post (private, followers, deleted, locked author) in HTML mode; json mode also allowed `friends` | Public/null audience only, not deleted/archived/expired, author not locked, both modes; id must be a full uuid | code, needs deploy + live test |
| 2 | High | `ai-job-worker` had no auth (verify_jwt off): anyone could trigger processing of any job / sweep 5 queued jobs (quota burn, double processing). CONFIRMED live | cron sends vault secret (reuses `wanas_push_drain_secret`); users may only kick a job they own (+60/min rate limit); anonymous or foreign job = 401/403 | migration + code, needs apply then deploy |
| 3 | Med | chat-media select policy open to anon: anyone with the public anon key can LIST every object path in the bucket. CONFIRMED live | policy limited to `authenticated`; public URLs keep working (bucket is public) | migration |
| 4 | Med | Public RPCs executable by anon (default PUBLIC execute on all 199 functions; many only check auth.uid() in the body). CONFIRMED live (`claim_moderation_owner`, `withdraw_available` answered anon) | revoke PUBLIC+anon execute on every function in `public`, re-grant what authenticated/service_role had; trigger functions revoked for all API roles; default privileges changed. No pre-login screen calls an RPC | migration |
| 5 | Med | anon had table privileges on every public table (RLS only) | revoke all from anon; keep SELECT app_config (update gate) and INSERT client_error_reports (crash reports) | migration |
| 6 | Med | profiles self-verification: the base profiles UPDATE/INSERT policy is not in source; if it allows column writes a user could set `is_verified`/`verification_tone` directly (client never does) | BEFORE trigger rejects changes to protected columns when the caller is `authenticated`/`anon` (definer RPCs/triggers unaffected); inserts force `is_verified=false` | migration, needs live test |
| 7 | Med | No rate limit on captions (Gemini video), transcribe, media-sign put (quota counter inflation), voice-token | `sec_rate_hit()` (service_role only) + per-user caps: captions 20/h, transcribe 60/h, media-sign put 120/h, voice-token 240/min | migration + code |
| 8 | Low | `client_error_reports` anon insert unbounded (table flood) | trigger: >60 rows/min globally are dropped silently, `extra` capped 8 KB, message/stack truncated | migration |
| 9 | Low | ai-chat / ai-video return provider traces when `body.debug` is sent | only when secret `WANAS_DEBUG=1` is set | code |

## Reviewed, no change (parked / by design)
- CORS `*` on all functions: auth is by Bearer token, no cookies, so it is not exploitable. Left as is.
- `media-sign` GET (b2 redirect) is unauthenticated by design: ref = `b2/<uid>/<ts>-<8hex>.<ext>` acts as a capability link. DM media on B2 is therefore link-secret, not RLS-protected. Decision for the owner: keep (fast) or require auth + ownership lookup.
- chat-media bucket is public: post media of `private`/`friends` posts is reachable by anyone who knows the (unguessable) path. Same trade-off.
- voice-token `live`: only `private` visibility is enforced; other restricted visibilities (followers/friends) are not checked for joining. Needs the live_sessions visibility enum to fix; parked.
- storage buckets have no file_size_limit / allowed_mime_types; not changed (would risk legit uploads up to the product limit).
- `push-drain` already checks a vault secret in the DB. OK. `validate_push_drain_secret` is service_role only. OK.
- Tables created in migrations: 62, RLS on 61 (`private` is a schema, not a table). Tables with RLS but zero policies are deny-all by design (ai_cache, ai_usage, storage_usage, poll_votes, client_error_reports reads).
- Not covered because source is not in repo: policies of profiles, posts, comments, messages, follows, blocks, notifications base tables. Live harness covers them from outside.

## Live baseline (anon only, before this patch)
anon read of profiles/posts/direct_messages/notifications/ai_chats/ai_jobs/push_tokens/withdraw_requests/verification_requests/profile_private/subscriptions/group_messages/stories/follows/blocks: denied.
anon insert posts/notifications/app_config/admins: denied. edge fns ai-chat/translate/captions/transcribe/voice-token/ai-video/media-sign reject missing/anon token. push-drain rejects bad secret.
FAIL (= findings 2,3,4): ai-job-worker open, chat-media listable, anon RPCs executable.

## Apply / test order (main WANAS agent)
1. Apply `supabase/migrations/20261203010000_sec_audit.sql`.
2. Deploy: ai-job-worker, share, media-sign, captions, transcribe, voice-token, ai-chat, ai-video (`python3 scripts/deploy_fn.py <slug>`).
3. `WANAS_QA_EMAIL=<aiproaz2026 QA> WANAS_QA_PASSWORD=... python3 scripts/sec_attack_e2e.py --burst` (all must PASS; anon part needs no login).
4. Regression: `python3 scripts/api_e2e.py` (an RPC that unexpectedly 401/403s as authenticated means 6a dropped a grant: re-grant it).
5. Smoke on phone/emulator: login, post, DM, live, council, push, AI chat job (cron secret path), share link in browser, update gate before login.
6. SQL spot checks:
   - `select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('anon',p.oid,'execute');` -> 0 rows
   - `select count(*) from cron.job where jobname in ('wanas-ai-jobs','wanas-sec-prune');` -> 2
   - Counts vs baseline (users 3, posts 9, stories 4, comments 7, live_comments 498, ai_chats 12, follows 1, push_tokens 2).
Rollback: re-grant execute to public on functions / anon on tables is NOT recommended; if one RPC breaks, `grant execute on function public.<f> to authenticated`.
