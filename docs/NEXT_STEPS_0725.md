# Open work at 07:25 (stream A)
Done in code (HEAD dedc612): designed dialogs/snackbar, comment sheet, compact owner menu, clip-player touch fix, video feed cards, AI assistant row in messages, OTP 6-8 digits, i18n deltas for 45 langs.
Pending:
1. i18n: finish langs missing /tmp/frag_<lang>.json (run `RESUME=1 node /tmp/mt_missing.mjs`, then i18n-apply.py per lang), catalog test must pass for FINAL.
2. Messages list redesign (tabs fit screen, drawn icons, badge on طلبات الونسة, polished rows).
3. Chat screen full redesign (header avatar/name -> profile, composer, bubbles, date separators).
4. Contact profile link: header + ركن الونسة card -> /profile of user; show display name + avatar.
5. Message requests routing: unknown senders -> طلبات الونسة (held rows exist: status pending), accept/delete/block/report bar.
6. Emulator functional sweep dark/light (emu_sweep_h.py), QA user cleanup, gofile upload.

## 07:29 update
- DONE: verification screen scrolls + sticky "تأكيد الاختيار" (select then confirm); DM guard migration applied LIVE (missing message_settings row => friends only; unknown senders now go to message_requests). Root cause of "direct delivery": no message_settings rows => treated as 'everyone'.
- New strings needing i18n (EN+FR+MT): "تأكيد الاختيار", "اختار لون الشارة الأول", "اتفعّلت شارتك" (run extract + i18n-sync hand.json again).
- Remaining UI for requests: requests bar inside chat (قبول/حذف/حظر/إبلاغ), no read receipts/typing until accepted (check app/chat/[id].tsx), requests list rows (renderRequest exists).
- Contact display_name for new signups is "@handle": fall back to username without "@" avatar -> initial letter.

## 07:42 queue (parent order: sweep-broken first, then redesigns, then sound/anim)
- Translate new strings by hand for top langs (MT service rate-limited): remaining 14 strings x most-used langs (es,de,tr,ru,hi,ur,id,pt,it,fa...).
- Badge unified (done: comments + user profile honor tone). Audit remaining places (chat header, search, stories).
- Account lock RLS audit: non-followers see only avatar/name/username/lock notice (posts, stories, followers, stats, media blocked server-side; search + share links).
- Perf pass: measure cold start (am start -W) before/after, lazy screens, defer init, i18n active lang only, FlatList tuning, SWR cache first screen, APK size.
- Sound (tab, publish, share, 9 reactions) + reaction animations, mute toggle; tiny clips, lazy preload.
- Chat lock: fingerprint test (adb emu finger), PIN fallback on web.
- Messages list + chat redesign, requests bar, profile open.
