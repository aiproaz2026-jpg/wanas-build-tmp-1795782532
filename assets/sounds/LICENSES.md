# أصوات ونس — المصادر والتراخيص · WANAS sound sources & licenses

All sounds in this folder are real sound-effect files taken from several free,
license-clean libraries (no single source, nothing generated in-house, nothing paid,
no sign-up-with-card). Every file below is cleared for commercial use inside the app.
Retrieved 2026-11-27.

كل الأصوات في الفولدر ده ملفات مؤثرات حقيقية متاخدة من كذا مكتبة مجانية (مش مكتبة واحدة،
ومش متولّدة عندنا، ومن غير أي فلوس أو تسجيل ببطاقة). كل ملف متأكد إن ترخيصه يسمح
بالاستخدام التجاري جوه التطبيق.

## Sources used / المصادر المستخدمة

| Source | Files | License |
|---|---|---|
| Kenney.nl — "Interface Sounds" + "UI SFX Set" packs (Kenney Vleugels) | 12 | CC0 1.0 (public domain, no attribution) |
| Android Open Source Project (Google) — frameworks/base `data/sounds` | 6 | Apache License 2.0 |
| Mixkit.co | 15 | Mixkit Stock Sound Effects Free License (free for commercial use, no attribution) |
| OpenGameArt.org | 2 | CC-BY 3.0 (attribution — given here) |
| Wikimedia Commons | 2 | CC0 1.0 |

Attribution required by CC-BY 3.0 is satisfied by this file (and any in-app
"About / حول" credits page that links here):
- "Backwards Button Press (UI sound)" by **fourier** — https://opengameart.org/content/backwards-button-press-ui-sound — CC-BY 3.0
- "Picked Coin Echo 2" by **NenadSimic** — https://opengameart.org/content/picked-coin-echo-2 — CC-BY 3.0

Apache-2.0 (AOSP): copyright Google / The Android Open Source Project; license
https://www.apache.org/licenses/LICENSE-2.0 (NOTICE:
https://android.googlesource.com/platform/frameworks/base/+/master/NOTICE).
This file serves as the NOTICE copy for those files.

Mixkit license: https://mixkit.co/license/#sfxFree — items may be used in commercial
End Products (this app) without attribution; the raw files must not be redistributed
standalone, which we do not do.

CC0: https://creativecommons.org/publicdomain/zero/1.0/

## Per-file ledger / سجل كل ملف

### `assets/sounds/ui/` — أصوات الواجهة (lib/ui-sounds.ts)

| File | Event | Source file / item | Author | License | Source URL |
|---|---|---|---|---|---|
| tap.wav | tap كل زرار | AOSP `effects/KeypressStandard.wav` | Google AOSP | Apache-2.0 | https://android.googlesource.com/platform/frameworks/base/+/master/data/sounds/effects/KeypressStandard.wav |
| toggle.wav | toggle | Kenney Interface Sounds `toggle_002.ogg` | Kenney | CC0 | https://kenney.nl/assets/interface-sounds |
| nav.wav | nav تنقل تبويبات | AOSP `effects/Effect_Tick.ogg` | Google AOSP | Apache-2.0 | https://android.googlesource.com/platform/frameworks/base/+/master/data/sounds/effects/Effect_Tick.ogg |
| back.wav | back رجوع | OpenGameArt "Backwards Button Press (UI sound)" | fourier | CC-BY 3.0 | https://opengameart.org/content/backwards-button-press-ui-sound |
| send.wav | send إرسال | Mixkit #1491 "Arrow whoosh" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/whoosh/ |
| receive.wav | receive وصول رسالة | Mixkit #2354 "Message pop alert" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/message/ |
| share.wav | share شير | Mixkit #3005 "Explainer video pops whoosh light pop" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/whoosh/ |
| refresh.wav | refresh تحديث | Kenney Interface Sounds `drop_001.ogg` | Kenney | CC0 | https://kenney.nl/assets/interface-sounds |
| success.wav | success نجاح | Mixkit #952 "Correct answer reward" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/notification/ |
| error.wav | error خطأ | Mixkit #2569 "Negative tone interface tap" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/click/ |
| notify.wav | notify إشعار + إشعار الصلاة + Push | Mixkit #2489 "Arabian mystery harp notification" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/notification/ |
| like.wav | like | Mixkit #2357 "Bubble pop up alert notification" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/pop/ |
| record-start.wav | بدء تسجيل صوت | AOSP `effects/VideoRecord.wav` | Google AOSP | Apache-2.0 | https://android.googlesource.com/platform/frameworks/base/+/master/data/sounds/effects/VideoRecord.wav |
| record-stop.wav | وقف تسجيل صوت | Kenney Interface Sounds `select_004.ogg` | Kenney | CC0 | https://kenney.nl/assets/interface-sounds |
| open.wav | فتح | Kenney Interface Sounds `open_001.ogg` | Kenney | CC0 | https://kenney.nl/assets/interface-sounds |
| close.wav | قفل | Kenney Interface Sounds `close_001.ogg` | Kenney | CC0 | https://kenney.nl/assets/interface-sounds |
| menu.wav | قائمة | Kenney UI SFX Set `rollover1.ogg` | Kenney | CC0 | https://kenney.nl/assets/ui-audio |
| done.wav | تم/إتمام | Wikimedia Commons "Simple Happy Beep.ogg" | waveplaySFX | CC0 | https://commons.wikimedia.org/wiki/File:Simple_Happy_Beep.ogg |

### `assets/sounds/ui/react-*.wav` — أصوات التفاعلات (lib/reactions.ts)

| File | Reaction | Source | Author | License | Source URL |
|---|---|---|---|---|---|
| react-wansatni.wav | ونسّتني | Kenney Interface Sounds `glass_001.ogg` | Kenney | CC0 | https://kenney.nl/assets/interface-sounds |
| react-wrood.wav | ورود | Mixkit #861 "Fairy message notification" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/message/ |
| react-athar.wav | أثر فيّ | Mixkit #951 "Positive notification" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/notification/ |
| react-mobhir.wav | مبهر | Mixkit #2820 "Magic marimba" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/notification/ |
| react-ahbbto.wav | أحببته | Mixkit #933 "Bell notification" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/bell/ |
| react-adaamo.wav | أدعمه | OpenGameArt "Picked Coin Echo 2" | NenadSimic | CC-BY 3.0 | https://opengameart.org/content/picked-coin-echo-2 |
| react-abkani.wav | أبكاني | Kenney Interface Sounds `glass_004.ogg` | Kenney | CC0 | https://kenney.nl/assets/interface-sounds |
| react-sakhsakhni.wav | سخسخني | Mixkit #2359 "Silly pop cluster" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/pop/ |
| react-laauafiq.wav | لا أوافقك الرأي | Mixkit #946 "Wrong answer fail notification" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/notification/ |

### `assets/sounds/*.wav` — نغمات الرسائل والرنين (lib/chat-preferences.ts, components/incoming-call.tsx)

| File | Use | Source | Author | License | Source URL |
|---|---|---|---|---|---|
| ring.wav | رنين المكالمات + «نغمة ونس» | AOSP `ringtones/Carina.wav` (looped x2) | Google AOSP | Apache-2.0 | https://android.googlesource.com/platform/frameworks/base/+/master/data/sounds/ringtones/Carina.wav |
| abkani.wav | نغمة محادثة | Kenney Interface Sounds `glass_003.ogg` | Kenney | CC0 | https://kenney.nl/assets/interface-sounds |
| adaamo.wav | نغمة محادثة | Mixkit #2320 "Guitar notification alert" | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/notification/ |
| mobhir.wav | نغمة محادثة | AOSP `notifications/pizzicato.ogg` | Google AOSP | Apache-2.0 | https://android.googlesource.com/platform/frameworks/base/+/master/data/sounds/notifications/pizzicato.ogg |
| wrood.wav | نغمة محادثة | Wikimedia Commons "Music Box.ogg" | unknown (CC0) | CC0 | https://commons.wikimedia.org/wiki/File:Music_Box.ogg |
| wansatni.wav | نغمة محادثة | Kenney Interface Sounds `bong_001.ogg` | Kenney | CC0 | https://kenney.nl/assets/interface-sounds |
| ahbbto.wav | غير مربوط حاليًا (legacy) | = ui/react-ahbbto.wav (Mixkit #933) | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/bell/ |
| athar.wav | غير مربوط حاليًا (legacy) | = ui/react-athar.wav (Mixkit #951) | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/notification/ |
| laauafiq.wav | غير مربوط حاليًا (legacy) | = ui/react-laauafiq.wav (Mixkit #946) | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/notification/ |
| sakhsakhni.wav | غير مربوط حاليًا (legacy) | = ui/react-sakhsakhni.wav (Mixkit #2359) | Mixkit | Mixkit Free License | https://mixkit.co/free-sound-effects/pop/ |

## Processing / المعالجة

Files were decoded, silence-trimmed, duration-capped (UI ≤ 2.5s, reactions ≤ 1.0s),
loudness-normalized (loudnorm, TP −1.5 dB), converted to mono 16-bit WAV
(44.1 kHz, ringtone 32 kHz) and kept under the original `.wav` names so no code,
metro config, or notification-channel references changed. File names, require()
paths, volumes, and behavior are untouched.

## Pending check / لسه محتاج

Final listening pass on a real device (loudness feel per event, ringtone loop
seam, notify length as a push/prayer sound). See report to the team.
