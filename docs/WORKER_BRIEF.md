# WANAS worker brief (read fully before touching code)

App: WANAS (Arabic RTL social app). Expo / React Native (expo-router) + TypeScript, Supabase backend (project `jsahypfghttityckdkpu`, NOT the old `ycqvqcbejzzbxsnkqkxk`). Read STATE.md first: it holds the user's requirements (Egyptian Arabic voice notes summarized) and decisions.

## Hard rules
- FREE ONLY. No paid plan, upgrade, credit or card anywhere (Supabase, Google, Expo, any service). If something needs payment, a phone number or SMS: STOP that item, note it in STATE.md under "Parked", tell the coordinator in one line, continue with other items.
- Never stop and never wait on the user. A blocked item is parked and revisited.
- No lossy compression of images/video, no auto-deleting stories/media. Caching, pagination, lazy loading, free fallbacks only.
- UI: Wanas look (colors/fonts in constants/theme, Cairo fonts), Egyptian colloquial Arabic names (ونسة، الشلة، كبسولة، ارتاح شوية). New features go in the existing place in the app.
- Never put secrets in files, commits, chat or messages. Get credentials only via the vault (see Access).
- Never put many video players in lists (OOM). Empty EXPO_PUBLIC_* values override `??`, use `||`. Media from storage paths must go through `publicMediaUrl`.
- No new npm deps without asking the coordinator. Do not touch `.github/workflows/*`, package.json version, or the throwaway build repo. Do not bump versions.
- Work ONLY on your stream branch, own files listed below. Shared files (lib/, constants/, app/_layout.tsx, package.json): add new files instead of editing; if an edit is unavoidable keep it minimal and mention it in your report.
- Migrations: only your number range, file `supabase/migrations/2026112700<NNNN>_name.sql`, written idempotent (`if not exists`, `create or replace`).

## Checks before every commit
- `npx tsc --noEmit` must be clean.
- `python3 scripts/api_e2e.py` (server test as test users, currently 56/56). Add tests for each new RPC/table.
- Verify features with real calls or the emulator, not only by reading code. The DB base schema was an inferred rebuild and lacks things the app expects.

## Access (vault, no secrets in text)
- GitHub: repo `aiproaz2026-jpg/wanas-app.` (trailing dot is part of the name, private). Token is the vault item `github-token-wanas-app-e6fea8` (password file under the vault dir). Push only your stream branch: `git push https://x-access-token:$(cat <vault path>)@github.com/aiproaz2026-jpg/wanas-app..git stream-X` (do not save the URL in git config).
- Supabase: Management API token is vault item `supabase-access-token-c30c6f`. Run SQL: `POST https://api.supabase.com/v1/projects/jsahypfghttityckdkpu/database/query` body `{"query": "..."}` (with several statements only the last result is shown). Edge functions deploy via `/functions/deploy?slug=<name>` multipart. Function secrets (GEMINI_API_KEY, LIVEKIT_*) already live as Supabase secrets.
- Ask the coordinator for vault access if the items are not visible to you; do not ask the user to paste anything.
- QA test account: wanas.qa@mailinator.com (password is in scripts/api_e2e.py). Clean up any test rows you create.

## Stream B: sounds, voice rooms, الونسة/messages (branch stream-b, migrations 1500-1599)
Files: lib/sounds*, assets/sounds/*, components/jitsi-room.tsx, app/council/*, app/chat/*, app/(tabs)/messages*, voice-token function.
1. New UI sounds, generated with python (original, no copyrighted samples): KEEP the pull-to-refresh sound exactly as is; soft Facebook-like tab-tap sound; one soft rising sound per reaction type. Respect the app sound toggle and device silent mode.
2. Voice rooms/sessions (LiveKit is the only provider, free tier): join, mic on/off, listeners, raise hand, admin controls (mute/kick/promote), tested with 2 participants (headless or emulator), plus UI sounds inside rooms.
3. الونسة (bottom-tab "الونسة" = messages) full audit: chat list, chat with text/image/voice/video, reactions, reply, delete, read receipts, typing; per-chat settings (mute/block/notifications/quality/privacy/who can message me) and global message settings. Fix everything found, with screenshots.

## Stream C: new post, quality/autoplay/data saver, video extras (branch stream-c, migrations 1600-1699)
Files: app/post/new*, app/(tabs)/new*, app/settings*, components/wanas-video.tsx, video-options.tsx, post-media.tsx, clip-player.tsx, lib/media.ts.
1. New post screen: "قوالب كتابة" opens real image-style text templates (backgrounds/gradients/patterns/fonts/alignment, live preview, publish as an image card). Rename the six idea cards to "أفكار للمنشور". Connect the colored-card strip to templates. Fix cut-off strip, empty gap under text box, avatar, low-contrast counter.
2. Settings: Autoplay = clear on/off switch on top + under it "Wi-Fi only" (default: Wi-Fi only on). Muted by default, only the most visible video plays, one player at a time, tap = sound/full player. Data saver: no autoplay, lighter thumbnails/no preload, "load original" on tap. Photo/video quality choice (original default). Test with 50+ posts on profile and Video tab (no OOM).
3. Video extras: captions toggle, PiP, change cover, per-video download permission, insights (views/reach/reactions).

## Stream D: Gemini, capacity, brand audit (branch stream-d, migrations 1700-1799; mostly docs/functions, no UI files)
Files: supabase/functions/translate, lib/translate.ts, docs/*.
1. Gemini assistant: create a new Gmail account WITHOUT a phone number through the cloud browser (credentials only via vault request, never in text). If Google forces phone/SMS: PARK it, note it, report one line. Create a free Gemini key on it, make it primary, old key automatic fallback. Handle 429/503 with retry + cache + friendly Egyptian Arabic errors.
2. Capacity table docs/CAPACITY.md: limit, free capacity, what we do for Supabase DB/storage/bandwidth/realtime/edge calls, LiveKit, Gemini, Brevo. Verify current free limits from official pages; cite URLs. Free fallbacks only.
3. Brand PDF audit `/downloads/big-part1-1d58f44c.pdf` (pp.7-8 badges, p.13 stories, colors, logo, typography, naming): docs/BRAND_AUDIT.md with a done/not-done list per item.

## Reporting
One-line milestone messages to the coordinator. Every report includes a "Parked/blocked" list. Final report: commits pushed, tests run, screenshots, files edited outside your list.
