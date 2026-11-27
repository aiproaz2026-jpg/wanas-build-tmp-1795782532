# WANAS capacity table (free tiers only)

Checked 2026-11-27 against the official pages listed in each row. Free only: nothing here needs a paid plan. Re-check before launch, limits change.

| Service | Limit (free) | What it means for WANAS | What we do | Source |
|---|---|---|---|---|
| Supabase DB | 500 MB database size. Project pauses after 1 week of inactivity. Max 2 active free projects. | Roughly tens of thousands of posts/comments (text only). Media never goes in the DB. | Keep media in Storage only, paginate every feed, prune old notifications/typing/presence rows with cron, no big JSON blobs. A daily ping (cron or app use) prevents the 1-week pause. | https://supabase.com/pricing |
| Supabase Storage | 1 GB total file storage. Max 50 MB per file on the free plan. | The tightest limit. About 1 GB of photos, voice and video combined. | No lossy compression of user media (house rule). Stories expire by their own 24h rule only through the existing purge-media function, never auto-delete posts. Videos over 50 MB are rejected with a clear Egyptian Arabic message. Thumbnails stay small. Watch usage weekly. Free fallback when near full: stop accepting new video uploads, keep text/photo. | https://supabase.com/pricing , https://supabase.com/docs/guides/storage/uploads/file-limits |
| Supabase bandwidth | 5 GB egress + 5 GB cached egress per month. | Video is the main consumer. A few hundred video views per month can use it up. | Lazy loading, one video player at a time, no preload in lists, thumbnails first, data saver mode, client caching of avatars/media, CDN-cached public URLs (cached egress is counted separately). | https://supabase.com/pricing |
| Supabase Auth | 50,000 monthly active users. | Far above the expected user count. | Nothing needed. Email codes go through Brevo (below). | https://supabase.com/pricing |
| Supabase API | Unlimited API requests. | No request cap, but DB size and egress still bind. | Pagination, select only needed columns, avoid polling. | https://supabase.com/pricing |
| Supabase Realtime | 200 concurrent connections, 100 messages/s, 100 channel joins/s, 100 channels per connection, 20 presence messages/s. | About 200 users online at once with a live socket. | Subscribe only on screens that need it (chat, council, notifications), unsubscribe on leave, one channel per screen, no realtime for feeds (pull to refresh), typing events throttled. | https://supabase.com/docs/guides/realtime/limits |
| Supabase Edge Functions | 500,000 invocations per month. 150 s wall clock, 256 MB memory, 20 MB max size (5 MB if deployed through the Management API), 100 functions per project. | Plenty for ai-chat, translate, voice-token, push-drain. | Cache translations and AI answers, client-side debounce, cron functions run at low frequency (push-drain not faster than needed), keep functions small. | https://supabase.com/docs/guides/functions/pricing , https://supabase.com/docs/guides/functions/limits |
| LiveKit Cloud (voice rooms) | Build plan, hard cap, no overage: 5,000 WebRTC participant minutes per month, 50 GB downstream transfer per month, 100 concurrent participants, 2 concurrent egress/ingress. Free projects share limits across all of one user's free projects. | 5,000 minutes is about 83 hours of one person connected. Five people in a room for one hour = 300 minutes. Audio-only keeps transfer far below 50 GB. | Audio only by default, no video in councils, no recording (egress), auto-leave after idle, short room token lifetime, show a friendly "الغرف الصوتية استراحة لحد أول الشهر" message when the cap is hit. Free fallback: the existing Jitsi room component stays as a backup provider. | https://docs.livekit.io/home/cloud/quotas-and-limits/ , https://livekit.io/pricing |
| Gemini API (assistant, translate) | Free tier: free of charge input/output for Flash models. Exact RPM/TPM/RPD per model are shown only inside Google AI Studio (docs do not publish a fixed table). Limits apply per project, not per key, and RPD resets at midnight Pacific time. Preview models are stricter. | A second key on the same Google project would NOT add quota. A key from a different project/account does. | Primary key from a separate account, old key as automatic fallback. Retry with backoff on 429/503, then try the next model, then the next key. Cache identical translation requests. Per-user daily cap in the edge function. Friendly Egyptian Arabic error when everything is busy. Free translation fallbacks already in lib/translate.ts (gtx, MyMemory). | https://ai.google.dev/gemini-api/docs/rate-limits , https://ai.google.dev/gemini-api/docs/pricing |
| Brevo SMTP (email codes) | Free plan: up to 300 emails per day after account approval. | 300 codes/day, about 9,000 per month. | One code per login attempt, resend cooldown of 60 s, max 5 sends per address per hour, no marketing mail. If the daily cap is reached: show "جرّب بعد شوية" and offer Google sign-in instead. | https://www.brevo.com/pricing/ |

## Priority order if something runs out
1. Storage (1 GB) and egress (5 GB) go first because of video. Cut: autoplay off by default for everyone, data saver on.
2. LiveKit minutes next. Fall back to Jitsi.
3. Gemini: fall back to key 2, then to the free translators; assistant shows a friendly retry message.
4. Brevo: Google sign-in as the alternative.

## Not verified
- Exact Gemini free RPM/RPD per model (only visible in AI Studio under the key's project).
- Supabase Realtime and Edge limits on the free plan can change; the tables above were read on the date at the top.

## Voice capacity: extra LiveKit Cloud projects

Each extra free LiveKit Cloud project adds its own free minutes. Add them as Supabase secrets, one set per project:

- `LIVEKIT_URL_2`, `LIVEKIT_API_KEY_2`, `LIVEKIT_API_SECRET_2`
- then the same three names with `_3` up to `_8`

The first project keeps the unsuffixed names. Secrets live only in Supabase, never in the repo. A patch for `voice-token` (docs/voice-token-multiproject.patch, not deployed from this branch) reads every configured set and assigns each room to one project by a hash of the room name, so everyone in a room joins the same project. Unset sets are skipped.
