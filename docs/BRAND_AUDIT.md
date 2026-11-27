# Brand audit: big-part1 (الهوية البصرية ودليل التنفيذ, 15 pages)

Source: `big-part1-1d58f44c.pdf` (image-only PDF, read page by page). Method: read the PDF pages, then checked the code. This is a code audit. Items marked "emulator?" were not checked on a running app. Parts 2-7 are not covered here yet.

Legend: DONE = matches the PDF in code. PARTIAL = exists but differs. NOT DONE = missing.

## 1. Identity: colors, font, direction (p.3)
| Item | PDF | Code | Status |
|---|---|---|---|
| Black background | #000000 | #000000 (`constants/brand.ts`) | DONE |
| Card color | #121216 | #121218 | PARTIAL (2 hex digits off, invisible, can align) |
| Pure white text | #FFFFFF | #FFFFFF | DONE |
| Gold | #F0C95A | #F2C85B | PARTIAL (small shift; PDF value should win if the owner wants exact match) |
| Red | #ED5565 | #ED5565 | DONE |
| Font Cairo, Arabic + Latin | Cairo | Cairo 400-900 loaded, applied globally | DONE |
| RTL, safe area, dark default, follows phone light/dark | yes | RTL + light/dark scheme in `lib/theme-provider.tsx` | DONE (emulator?) |
| Languages list: Arabic, English, Français, Español, Deutsch, Persian, Kurdish, Chinese, Korean, Amharic | 10 | ar, en, fr, de, es, pt, it, tr, ru, nl, id, hi, ur, fa, zh, ja, ko, pl | PARTIAL: Kurdish and Amharic missing. Extra languages exist. |

## 2. Splash (p.4)
| Item | Status |
|---|---|
| W logo centered with WANAS text under it | DONE (`components/launch-splash.tsx`, `launch-screen.tsx`) |
| "Built and programmed by" small text above logo | DONE |
| Name "ABD.ALLAH ZOHAIR OMARA" under it | DONE |
| Black background, white text, same screen in all languages | DONE (emulator?) |
| Yellow dot on the W logo (cover page logo) | NOT VERIFIED: check `assets/images/wanas-logo-*.png` and icon visually |

## 3. Reactions (p.5)
| Item | Status |
|---|---|
| 9 reactions: ونسّتني, ورود, أثر فيّ, مبهر, أحببته, أدعمه, أبكاني, سخسخني, لا أوافقك الرأي | DONE (`constants/wanas.ts`, same order, same names) |
| 3x3 grid of cards, big icon + name, selected one gold-bordered | DONE in `components/ReactionPicker.tsx` (emulator?) |
| Own sound per reaction | DONE: `assets/sounds/*.wav` has one file per reaction. Stream B is replacing them with softer rising sounds. |
| Haptic + icon grows and flies up on press-and-hold | PARTIAL: check haptics/animation in ReactionPicker (emulator?) |
| Long press on the react button shows all reactions | DONE (emulator?) |

## 4. Post options menu (p.6)
| Item | Code (`components/post-actions.tsx`) | Status |
|---|---|---|
| Save | "حفظ في المحفوظات" | DONE |
| Share (story, message, friends, copy link) | "مشاركة داخل ونس" + "نسخ/مشاركة الرابط" | PARTIAL: confirm the sheet offers story / message / friends |
| Interested / not interested (with undo) | present | DONE |
| Mute post, post notifications | present | DONE |
| Unfollow while staying friends | "إلغاء المتابعة" (separate from unfriend) | DONE |
| Hide post, report | present | DONE |
| Block, in red, last in the list | present, red, last | DONE |
| Applies to video, image, voice, file | shared component | DONE (emulator?) |

## 5. Verification and badges (pp.7-8)
| Item | Status |
|---|---|
| Verification free for all users | DONE (`app/verification.tsx` text + `claim_founding_badge`/`set_my_badge_tone`) |
| Badge shape fixed: embossed multi-point star, black edge, white check | DONE (image assets in `assets/badges/*.png`, same in both themes) |
| Always next to the username, repeated on profile and comments | PARTIAL: check `VerificationBadge` is used in comments, profile header, chat header (emulator?) |
| 6 main colors: red, orange, dark blue, green, purple, yellow | DONE (`PRIMARY` tones) |
| Meaning: red = public/official, blue = confirmed identity, yellow = distinguished, purple = special, orange and green by Wanas system | PARTIAL: mapping is in code comments; owner and admin tabs exist. User-facing explanation per color: check `app/verification.tsx` |
| 3 sizes next to the name (large/medium/small) | DONE: `VerificationBadge` takes `size` and `small` |
| Soft colors: pink, light blue, mint, rose, white, black | DONE (15 colors total) |
| Earth colors: tan, teal, olive | DONE |
| Color board with 3 groups and swatches | DONE (grouped picker, 3 per row) |
| "Embossed stamp is the final shape, swatches are samples only" | DONE |

## 6. Voice councils (p.9)
| Item | Status |
|---|---|
| Owner sets public or private | DONE (`kind` field, `app/(tabs)/councils.tsx`) |
| Public = join directly, private = request then approval | DONE in server fields (`join_request` flow: emulator?) |
| Listener raises hand, only admin opens/mutes the mic | DONE (`raiseHand`, hand policy; stage controls). Stream B is retesting with 2 participants. |
| Admin appoints assistant admin | PARTIAL: role menu has promote to speaker; check an "assistant admin" role exists |
| Reactions in chat, admin can lock or open chat | DONE (`reactions`, `comments` room settings) |
| High audio quality, recording only with admin permission | PARTIAL: `is_recorded` flag exists; recording itself needs a free path (LiveKit egress is limited to 2 on free, see CAPACITY.md) |

## 7. New post (p.10)
| Item | Status |
|---|---|
| Plus button opens full screen, not small icons | PARTIAL (`app/post/new.tsx`; Stream C is reworking it) |
| Types: image, video, voice with plain background, PDF/DOCX files, link with preview card, live | PARTIAL: verify link card and live tiles |
| Extras: video thumbnail, feeling/activity, location, mention | PARTIAL: cover picker and feelings sheet exist; check location |
| Privacy: me only, friends, friends of friends, specific people, public, public except friends | PARTIAL: code has public, friends, friends of friends, except friends, private; "specific people" is missing from `app/post/new.tsx` |

## 8. Video as full post, reposts (p.11)
| Item | Status |
|---|---|
| Video has reactions, comments, repost, share, save, 3-dot menu | DONE (emulator?) |
| Repost with your own opinion above the original, original shown in small card | PARTIAL: check repost-with-comment flow in `app/post/[id].tsx` / post-card |
| Videos appear in Home and in the Video tab (friends and others) | DONE |
| Live stream with red LIVE badge | PARTIAL: `app/live` exists, badge to verify |

## 9. Comments and voice comments (p.12)
| Item | Status |
|---|---|
| Comments on a separate page for all content types | DONE (`app/post/[id].tsx`) |
| Owner locks comments for everyone or for specific people, opens for others | PARTIAL: lock exists; "specific people only" to verify |
| High-quality voice comment on any content, hold to record | DONE for voice notes in `components/voice-note.tsx`; hold-to-record on comments: emulator? |
| Same high-quality audio as councils | DONE (same recorder path) |

## 10. Stories (p.13)
| Item | PDF | Code (`app/story/new.tsx`) | Status |
|---|---|---|---|
| Stay time 6 / 12 / 24 / 36 / 48 hours, max 48 | yes | `DURATIONS = [6,12,24,36,48]`, default 24 | DONE |
| Max length 90 seconds | yes | rejects video over 90 s (voice stories capped at 60 s) | DONE (voice story is 60 s, PDF says 90: PARTIAL) |
| Content: image, video, voice, text, "text with quotes", voice note, music, stickers, links, frames and filters | 10 content tiles | image, video, audio, music picker, filters; text cards and stickers in `story-editor.tsx` / `stickers.tsx` | PARTIAL: quote-style text, links and frames not found as tiles in the new-story screen |
| Templates, frames and filters, music from library or phone | yes | filters + music picker | PARTIAL: frames/templates missing |
| Privacy: me only, friends, friends of friends, all, all except friends, specific people | 6 | private, friends, close friends, friends of friends, public, except friends | PARTIAL: "specific people" missing; "close friends" is extra |
| Layout: duration chips on top, content grid, privacy chips | grid | chips, no content grid | PARTIAL |

## 11. Navigation and top bar (p.14)
| Item | PDF | Code | Status |
|---|---|---|---|
| Bottom bar order (right to left): Home, Video, Councils, Messages, Settings | 5 tabs | Home, Video, Councils, Messages, **Profile**; settings tab hidden (`href: null`) | PARTIAL: tab 5 is Profile, PDF wants Settings (profile moves to top bar) |
| Top bar next to logo, right to left: notifications, profile, friend requests, quiet mode | W logo, bell, profile, friend requests, moon | quiet mode is a quick tile on Home (`app/(tabs)/index.tsx`), no moon icon in a top bar | NOT DONE (needs UI, outside Stream D files) |
| Tap Home/Video/Councils twice = refresh | yes | `tabPressListener` on index/video/messages | PARTIAL: councils tab has no listener |
| Pull down to refresh | yes | `sound-refresh-control` | DONE |
| Messages and settings refresh on long press... "without refresh" | yes | not checked | emulator? |
| Settings contains: groups, pages, appearance (dark/light/phone), quiet mode with schedule, logout (red) | yes | settings hidden tab exists at `app/(tabs)/settings.tsx` | PARTIAL: verify the 4 rows + red logout |
| Bottom bar mirrored (Home right, Settings left) | RTL | RTL | DONE (emulator?) |

## 12. Quiet mode (p.15)
| Item | Status |
|---|---|
| Moon button in the top bar toggles it | NOT DONE (see 11) |
| Paused: comment, message, council invite, reply/mention, friend request notifications (red "paused") | PARTIAL: `app/quiet-mode.tsx` has schedule + digest; per-type list not seen |
| Keeps working: browsing, videos, councils/listening (green) | DONE by design (only notifications are paused) |
| Auto schedule 11 PM to 7 AM suggested | DONE (defaults 23:00 to 07:00) |
| Missed notifications shown grouped | DONE ("إشعارات وقت الهدوء") |

## 13. Cover page and contents (pp.1-2)
Logo W with yellow dot, title "الهوية البصرية ودليل التنفيذ", credit "Built and programmed by ABD.ALLAH ZOHAIR OMARA", 14 sections. Credit text: DONE. Logo dot: verify the icon.

## Summary: what to fix (docs only here, UI belongs to other streams)
1. Add Kurdish and Amharic UI languages (catalog/i18n files).
2. Tab 5 = Settings, profile into a top bar; add the moon, friend requests, profile, bell icons to a top bar (UI, needs the owner of those files).
3. "Specific people" privacy for posts and stories.
4. Story: quote text, links, frames/templates tiles; voice story 90 s.
5. Colors: decide whether to align gold to #F0C95A and card to #121216 (tiny change in `constants/brand.ts`).
6. Councils tab double-tap refresh; assistant admin role.
7. Emulator pass over every "emulator?" row.

---

# Part 2 (`big-part2-73dbeb65.pdf`, 15 pages)

Pages 1-2 are new (printed pages 16-17). Pages 3-15 repeat part 1 (cover, colors, splash, reactions, post menu, badges, councils, post, video, comments, stories, navigation; same image hashes). Those are covered above. Same method: code audit, "emulator?" = not run on a device.

## Printed p.16: Profiles and privacy (section 13)
| Item | Code | Status |
|---|---|---|
| Tapping any person opens their page like Facebook and shows their posts | `app/user/[id].tsx` (profile + public posts) | DONE (emulator?) |
| Lock profile: friends only ("قفل ملفي، الأصدقاء فقط يشوفوه") | `profile_private` / per-field privacy in `app/profile-extras.tsx`; no single "lock profile" switch found in the profile options sheet | PARTIAL |
| Mute: person stays a friend but their posts are not shown to you, they still see yours | `muted_users` table + mute button on `app/user/[id].tsx` | DONE (label in sheet should read "ميوت، يفضل صديق بس منشوراته ما تظهرلوش") |
| Unfollow while staying friends | exists on posts (`إلغاء المتابعة`); not in the profile options sheet | PARTIAL |
| Block (red, last) | red ban icon, two-way block | DONE |
| "Profile options" bottom sheet with the 4 rows above | profile screen uses icon buttons (mute, block) instead of a sheet | PARTIAL (UI) |

## Printed p.17: Suggested additions and checkpoints
Suggested additions, status in code:
| Item | Status |
|---|---|
| Security: two-step verification, device management, biometric lock | PARTIAL: `app/two-factor.tsx`, `components/mfa-gate.tsx`, `message-lock-gate.tsx` (biometric/device lock for messages). Device management list not found. |
| Content: polls, scheduling, drafts, hashtags + discovery, translate post on tap | PARTIAL: polls in attachment bag and `app/discover.tsx` search, translate button via `lib/translate.ts`; scheduling exists for messages (`scheduled-message-worker`), post scheduling not found; drafts not found |
| Messages: voice, calls, vanishing messages, groups | DONE (voice notes, `app/call`, disappear timer in chat, group chat in الشلة) |
| Councils: register, schedule, reminder | DONE (`app/(tabs)/councils.tsx`, schedule + reminder) |
| Customization: font size, data saver, activity and usage time | PARTIAL: data saver (Stream C), `app/wellbeing.tsx` for usage time, font size setting not found |
| Growth: invite by link, stats for mentioners | PARTIAL: invite/share links exist (`lib/links.ts`, `share-sheet.tsx`), web domain not registered; creator stats in `app/creator.tsx` |

Checkpoints (questions the PDF asks the owner; answers found in the code, owner must confirm):
| Question | Answer in code |
|---|---|
| Cairo font, will you keep it? | Yes, Cairo everywhere |
| Sounds: generate them or do you have files? | Generated: `assets/sounds` (9 reaction wavs + `ui/` set); Stream B is replacing tab/reaction sounds |
| People in sharing: what do you mean? | Share sheet to friends/messages/story/link; no reply needed unless the owner wants more |
| Soft and earth colors: badges or theme? | Badges (15 tones) |
| Quiet-mode notifications: grouped or ignored? | Grouped (digest screen); this is the PDF default on p.15 |
| Reaction icons: yours or my choice? | Emoji glyphs now; custom icons would need owner files |

## Part 1+2 combined fix list additions
1. Profile options sheet with lock profile / mute / unfollow-keep-friend / block, per PDF p.16.
2. Device management list in security settings; font size setting; post drafts and scheduling.
3. User approval 18:34: prayer-time silence, quiet-mode moon in the top bar and Ramadan mode are now planned (see below when done).
