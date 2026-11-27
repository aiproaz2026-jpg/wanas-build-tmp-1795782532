
## 2026-11-27 17:12 (v1.0.5 in progress, NOT built/pushed)
Done+committed locally: profiles trigger/backfill, FKs, RPCs (migrations 0400-0900), catch-all +not-found, /clips route fix, post-delete undo, owner admin+red badge, admin verification tab, 15-colour pickers, verification screen matches brand PDF pages 7-8, first-100 founding badge (yellow, founding_members table, test mailinator/+wanastest excluded), set_my_badge_tone RPC, voice via LiveKit (components/jitsi-room.tsx + voice-token function).
Pending: headless/emulator test of voice join (headless chrome showed status stuck, not yet debugged), voice story, filters, comment actions, post card redesign (user 17:11), profile ensure safety net, emulator login sweep, bump 1.0.5/7, build, gofile.

## 17:19 update
Done locally since last STATE: post card redesign, voice story + story viewer media-url fix, smooth filters with media thumbnails (post+story), clean video player, theme remount, display_name fixed in DB. Voice join verified in headless Chrome.
Pending: comment actions (copy, report, pin, hide, sort, share link, reactions on comments), profile ensure/upsert safety net in app, emulator login sweep (workflow update: login qa user, More menu, voice room, video publish, feed screenshots before/after), re-run scripts/api_e2e.py, bump 1.0.5/versionCode 7, scan secrets, push to throwaway (public->build->private), gofile, report with screenshots.
17:20: avatars in Home composer + story rings (raw-path fix), setCachedAvatar after photo change. Pending list unchanged (comment actions, emulator login sweep incl. avatar/video/feed screenshots, bump, build, gofile).

## قائمة بلاغات المستخدم (17:00–17:32) — حالة v1.0.5
(كود + سيرفر: تم. إثبات الإيميوليتر: ينتظر نتيجة الـCI sweep)
- hooks crash بعد النشر: متصلّح محليًا (NewPostScreen) — تحقق إيميوليتر: معلّق
- tint/فلاتر/شريط الفلاتر: تم كود — تحقق: معلّق
- مشغّل الفيديو (صوت/سرعة/تقدّم/تكرار/ملء الشاشة): مشغّل واحد WanasVideo — ملف المستخدم فيه صوت AAC (ffprobe) — تحقق: معلّق
- ثيم، الاسم، الأفاتار، أفاتار القصص: تم — تحقق: معلّق
- قائمة المزيد/route: تم (/+not-found + اللقطات) — تحقق sweep
- البادجات/المالك/أول 100: تم على السيرفر (اختبار تسجيل جديد)
- القصص: منفصلة (public_stories للفيديو العام) + تفاعل (ردود/تفاعلات/تعليقات/مشاركة/منشن) — api_e2e 54/54
- مشاركة ونس (ShareSheet) + الروابط wanas:// — تم كود، الدومين الويب غير مُسجّل
- قوائم الفيديو (VideoOptions) + تخطيط مشغّل الفيديو + تباين الأيقونات: تم كود
- صوت تبويب الفيديو: السبب كان p.muted=true، اتبدّل بالمشغّل الموحّد
- تعليقات (نسخ/تثبيت/إبلاغ/ترتيب): migration 1000 مطبّقة
- غرفة الصوت: LiveKit headless شغّال، إيميوليتر معلّق

## backlog v1.0.6 (لا تأخّر 1.0.5)
- ترجمة: تم كود (lib/translate.ts: gtx أولًا ثم Gemini edge fn ثم MyMemory) — اختبار إيميوليتر + اختبار تبديل لغة الواجهة/RTL + نصوص ثابتة
- أصوات: استبدال صوت التاب وأصوات التفاعلات (ناعمة، صوت لكل تفاعل) مع الإبقاء على صوت الريفريش كما هو؛ توليد أصلي بالـpython، احترام مفتاح الصوت وsilent mode
- فيديو: ترجمة/كابشن تلقائي، PiP، تغيير الغلاف، إذن التحميل لكل فيديو، إحصائيات (مشاهدات/وصول/تفاعلات)
- مواقيت الصلاة: تم التحقق (القاهرة 27/11: الفجر 4:58 الظهر 11:43 العصر 2:35 المغرب 4:55 العشاء 6:16)
- رابط الويب لمشاركة ونس: دومين غير مسجّل (placeholder)
- (17:44) الجلسات/غرف الصوت: إصلاح كامل (دخول، مايك، مستمعين، رفع إيد، تحكم الأدمن) + اختبار إيميوليتر بمشاركين اثنين، وصوت واجهة داخل الغرف
- (17:44) سعة النظام: جدول حدود (Supabase DB/storage/bandwidth/realtime/edge، LiveKit، Gemini، Brevo) بالأرقام + تقليل الاستهلاك (ضغط، كاش، pagination، realtime فقط عند الحاجة، تنظيف قصص 24 ساعة) + بدائل مجانية بتحويل تلقائي — مجاني فقط، لو أي خطوة تحتاج دفع: توقف وبلّغ
- (17:45) Gemini مساعد التطبيق: تأكيد المفتاح (حساب aiproaz2026، مفتاح واحد)، رد بالعامية المصرية، retry/cache على 429/503، بديل مجاني ثانٍ، رسائل ودية بدل الأخطاء الخام، اختبار إيميوليتر

## قرارات المستخدم 17:45-17:46 (تلغي ما قبلها)
- ممنوع حذف القصص تلقائيًا (أبرز القصص تفضل): تم إيقاف cron purge-media (jobid 3) على مشروع aiproaz2026. القصص الحالية 12، المنتهية 0، لا شيء اتمسح.
- ممنوع ضغط الصور/الفيديو: compressImage بقت return m (الأصل). (نسخة 1.0.5 الجاري بناؤها لسه فيها ضغط الصور — الإصلاح في 1.0.6.)
- الكاش/pagination/lazy/CDN مجاني فقط للسعة.
- مساعد Gemini: حساب Gmail منفصل جديد + مفتاح Gemini مجاني، القديم احتياطي تلقائي. لا مزوّدين تانيين. لو جوجل طلب رقم/SMS: توقف وبلّغ.
- اشتراكات (بدون دفع حقيقي)، اختيار جودة الصور/الفيديو (أصلي افتراضي)، مراجعة PDF الهوية بنودًا بنودًا: v1.0.6.
- (17:47) لقطة "منشور جديد" v1.0.4 — ملاحظات للمراجعة (لا تغيير قبل شرحه): الأفاتار حرف "ع" بدل الصورة (متصلّح محليًا في 1.0.5 — تحقق)، مسافة فاضية كبيرة تحت صندوق النص قبل أزرار القوالب/الموسيقى، بطاقات القوالب (6) ثقيلة ومتكررة، شريط البطاقات الملوّنة مقطوع من الجانب والأسفل (ممكن تمرير أفقي لكن بدون مؤشر)، "5000 حرف متبقي" ضعيف التباين.
- (17:47) المنشور الجديد (v1.0.6): زر "قوالب كتابة" يفتح قوالب تصميم حقيقية (النص كصورة: خلفيات/تدرجات/أنماط/خطوط/محاذاة، معاينة حية، نشر كبطاقة صورة)؛ البطاقات الستة تتغيّر تسميتها إلى "أفكار للمنشور"؛ شريط البطاقات الملونة يتوصّل بالقوالب؛ إصلاح القص/الفراغ/الأفاتار/التباين؛ لقطة إيميوليتر.
- (17:48) الرسائل/الونسة: مراجعة شاملة (قائمة المحادثات، الشات: نص/صورة/صوت/فيديو، تفاعل، رد، حذف، تأكيد قراءة، كتابة، إعدادات لكل شات: كتم/حظر/إشعارات/جودة/خصوصية/من يراسلني، وإعدادات عامة للرسائل) + لقطات. تحديد أي "ونس" المقصود بالقوائم (تبويب "الونسة" في الشريط السفلي = الرسائل).

## قاعدة التسليم الجديدة (17:51): لا APK للمستخدم إلا النسخة الكاملة بعد sweep كامل؛ 1.0.5 نقطة داخلية فقط.
## شارات (17:51): الستة الأساسية (red, orange, green, blue, yellow, purple = مجموعة "الألوان الأساسية" في PDF ص7-8) للمالك/المدفوع فقط؛ أول 100 يوثّقوا مجانًا بالتسعة الباقية (افتراضي sky). migration 1300 مطبّقة، اختبار api_e2e.
## خطة الشارات النهائية (17:53) — لسه تتنفّذ في هذا الإصدار الكامل
- أول 100: الـtrigger يسجّل founding_members(seq) ويبعت إشعار خاص "تقدر توثّق حسابك لأنك من أول 100 مستخدم، أنت رقم #N" (في تبويب الإشعارات وفي قسم التوثيق بالملف الشخصي لصاحبه فقط). الرقم لا يظهر علنًا ولا على الملف العام.
- التوثيق لا يتفعّل تلقائيًا: RPC claim_founding_badge(p_tone) يتحقق (عضو founding + لون من التسعة) ويفعّل فورًا.
- الستة الأساسية: فئة مدفوعة. تصميم مجاني: شاشة "اشتراك ونس" (خطة + طلب اشتراك + طريقة دفع placeholder: تحويل يدوي)، المالك يوافق من تبويب الإدارة، الموافقة تفتح الألوان الستة للمستخدم (subscriptions table + RPC). لا معالجة دفع حقيقية ولا بطاقة.
- (18:15) تشغيل تلقائي للفيديو من الإعدادات زي فيسبوك: (واي فاي وبيانات / واي فاي فقط / أبدًا) الافتراضي واي فاي فقط؛ كتم افتراضيًا، الفيديو الأكثر ظهورًا فقط يشتغل ويقف عند التمرير، مشغّل واحد فقط في أي وقت (بدون بناء مشغّلات كثيرة في القوائم — يحافظ على إصلاح OOM)، لمسة = صوت/مشغّل كامل؛ تحقق إيميوليتر: الملف الشخصي وتبويب الفيديو بـ50+ منشور.
- (18:15 تبسيط) التشغيل التلقائي: مفتاح تشغيل/إيقاف واضح في الأعلى + تحته خيار 'واي فاي فقط' (الافتراضي: واي فاي فقط مفعّل).
- (18:15) توفير بيانات في الإعدادات: لما يكون شغّال: لا تشغيل تلقائي، وتحميل أخف افتراضيًا (صور مصغّرة/بدون preload) مع 'حمّل الأصلي' بلمسة؛ لا ضغط للمرفوع أبدًا؛ يتربط بإعدادات الجودة (أصلي افتراضي).
- قاعدة (18:17): أي خطوة تتعطّل (Gmail/هاتف/مزوّد): تتأجّل وتتسجّل هنا، والشغل يكمل على الباقي؛ بلاغ سطر واحد للأب؛ ممنوع الانتظار على المستخدم.
## 18:22 stream split: workers B/C/D on branches stream-b/c/d (docs/WORKER_BRIEF.md). Stream A (me): first-100 DONE, subscription screen DONE (app/subscription.tsx, owner approves inside it). Merge + single build + sweep are mine. Local branch main = stream A (remote main has old unrelated history, not overwritten).
Parked: none.
## 19:11 parent asks (A): (1) app_releases notes at ship time, accurate; (2) refresh docs/PDF_CHECKLIST.md at freeze; (3) owner: verified red, request flow hidden, subscription card hidden for owner/paid: DONE; (4) email-code login test: Brevo SMTP configured (rate_limit_email_sent=30/h); my test hit 429 at 19:10 from earlier signups, retest after the hourly window, read code from mailinator public inbox; Google sign-in verified only by config (external_google_enabled=true), emulator check needs real Google account => parked, report; (5) extend emu_sweep to cover 4:47-5:30 complaints at freeze.
Parked: Gemini Gmail (D), Google sign-in on emulator (needs real Google login).

## Parked (stream-b)
- Voice-message transcription: edge fn `transcribe` deployed, "تفريغ لنص" button wired, but the Gemini key has no free quota (429). Needs a key with free quota (secret GEMINI_API_KEY).
- Server-enforced temporary mute: mute is client-local (chat-preferences muteUntil); needs the push pipeline owner to read a server table.
- Legacy DM media and squad media still live in the public `chat-media` bucket (new DM media uses private `dm-media`).
- No Android emulator: UI verified by tsc + e2e scripts + headless voice rooms only. Screen capture protection / PIN / hidden-chat notification text moved to stream D.
- Profiles columns (bio/city) of locked accounts are readable via API; UI hides them.
- Voice capacity (parked): extra free LiveKit Cloud project not created (needs a human sign-up). Code is ready: set Supabase function secrets LIVEKIT_URL_2, LIVEKIT_API_KEY_2, LIVEKIT_API_SECRET_2 (and _3.._8 for more); rooms shard by hash and clients auto-fail over. Each project adds its own free minutes.
- Not built from the PDF audit: stamps maker extras (cutout, free crop, overlays, sound, pack sharing; only "اختم الصورة" full-stamp save exists), حضوري toggle, per-person ringtone, call PiP window, group call from the info page.

## 20:37 stream-e (E): share sheet v2 · post/video "..." menus · remix
- ShareSheet (components/share-sheet.tsx): tiles (صفحتي · قصتي · ابعت لصاحب · انسخ الرابط · خيارات تانية) + search + multi-select friends/squads + batch send (direct_messages/group_messages + shares row) + preview + real link row.
- ActionSheet (components/action-sheet.tsx): unified bottom sheet (sections, icon boxes, hints, badges, switch trailing, RTL, safe-area, dark/light). post-actions.tsx and video-options.tsx rebuilt on it: copy link, share, save, download, card export, remix, hide-from-profile, download privacy, watermark switch, insights, archive/delete, report/block/unfollow.
- Remix (migration 20261127001700_remix.sql applied live): remix_settings (allow/auto_approve), remix_requests (pending/approved/declined), RPCs remix_status/request_remix/respond_remix/remix_settings_get/set; per-video override via patch_post_music {rmx:'allow'|'deny'}. Notifications: remix_request/remix_auto/remix_approved/remix_declined + approve/decline buttons in app/notifications.tsx. Settings screen app/remix.tsx (+ entry in guide).
- Remix composition: lib/remix.ts composeRemix -> on-device ffmpeg vstack 1080x1920 (top original, bottom yours), amix audio, crf18 (graph verified locally: 1080x1920, audio, correct duration). post/new.tsx: remixOf param -> banner, compose before upload, music {remix_of, remix_credit}. Fallback = embed (post card shows "ريميكس مع @owner" linking the original).
- Links: lib/links.ts now points at Supabase edge function share (deployed v1, verify_jwt=false) instead of the dead github.io placeholder. NOTE: gateway forces text/plain on GET, so HTML hosting is being re-done (in progress).
- Tests: tsc clean, api_e2e 99/99 (18 new remix checks), dm_e2e 67/67, vitest 35 passed.

## 20:38 stream-e (E) update: web link now real
- Supabase gateway serves every edge-function GET as text/plain (and Storage forces text/plain for .html), so HTML can't be hosted there. Moved the landing page to a NEW public repo aiproaz2026-jpg/wanas-links with GitHub Pages (free): https://aiproaz2026-jpg.github.io/wanas-links/?p=/post/<id>
- The page reads the post from the share function (?json=1, public posts only, CORS *) and renders author + media (video/image/audio) + body, with "افتح في تطبيق ونس" (wanas://post/<id>) and a mobile auto-attempt. Verified: HTTP 200 text/html, Chrome screenshot renders correctly (RTL, dark).
- lib/links.ts WEB_BASE = that Pages URL (trailing slash so ?p= survives the 301).

## 20:41 stream-e (E): Android App Links live
- A gave the signing cert (debug.keystore, androiddebugkey). Published .well-known/assetlinks.json (package space.manus.wanas.t236350328582319 + SHA-256) at the HOST ROOT via a new public repo aiproaz2026-jpg.github.io (user Pages site), with .nojekyll so the dot-folder is served. Verified: https://aiproaz2026-jpg.github.io/.well-known/assetlinks.json = 200 application/json.
- WEB_BASE is now https://aiproaz2026-jpg.github.io (root, short links: /?p=/post/<id>); app.config.ts gained an https autoVerify intent filter for that host, pathPrefix "/". wanas:// still registered.
- The earlier /wanas-links project site still works (same page) and is kept so nothing already shared breaks.

## 20:18 stream-e (E): real video quality (720p/480p renditions, on-device)
- At upload (app/post/new.tsx): after the untouched original starts uploading, lib/video-renditions.ts makeRenditions() runs ffmpeg in parallel and builds 720p + 480p (`scale=-2:min(ih,H)`, libx264 veryfast crf 24, aac 128k, +faststart). Both are uploaded beside the original and stored as posts.music.rd = {"720": path, "480": path}. The original is never re-encoded and stays «الأصلي».
- Storage guard: renditions are only made for videos >= 8 MB (RD_MIN_BYTES) and only when the ffmpeg kit is present; any failure just publishes the original. Extra storage ≈ 0.7–1.2 MB/min (480p) + 1.5–2.5 MB/min (720p) at crf 24 → roughly 2–4 MB extra per 60s video, capped by the 8 MB floor.
- Player: quality menu is now تلقائي / الأصلي / 720p / 480p (was «تشغيل عادي / توفير البيانات»). auto = 720p on wifi, 480p on cellular via expo-network. Choice persists in media-prefs (legacy "light" → 480). ClipPlayer reads music.rd by postId (or a renditions prop) and rebuilds the player when the source changes. Old videos without renditions show «الأصلي بس» and play the original.
- Settings → جودة عرض الفيديو has the same four options. Tests: tsc clean, api_e2e 99/99, dm_e2e 67/67, vitest 35 passed.

## 20:28 stream-e (E): effects engine v1 (stage 1 of story editor/effects)
- NEW native dependency: @shopify/react-native-skia ^2.14.0 (MIT; peers react>=19, RN>=0.78, reanimated>=4, worklets>=0.7 all satisfied). Needs a rebuild (native). If Skia or its shader fails to load, everything falls back to the SVG color-matrix path, never a crash.
- lib/story-effects.ts: 65 effects in 8 groups (مميز، ألوان، سينما، فنتج، ليلي، شتوي، ونس، مرح); old keys kept. components/fx-canvas.tsx: one SkSL shader (color matrix, glitch bands, RGB split, ripple, unsharp "8K", vignette, grain, scanlines, animated). components/fx-overlays.tsx: code-generated particles (snow, rain, stars, sparkle, hearts, bokeh, dust, light leak, flare) with Animated native driver. components/media-filters.tsx: FilterLayers picks Skia -> SVG matrix -> tint bands; FilterPicker redesigned (circular previews, group tabs, strength, hold-to-compare, apply/cancel). Story composer has an «تأثيرات» button that opens it.
- Assets/licenses: nothing external is bundled. All effects are original code; Skia is MIT. (Clipabay CC0 LUT pack was researched but NOT bundled; its CC0 claim is the site's own statement.)
- Not yet verified on a device/emulator (needs the native build). Video stories/posts get particles + tint bands (per-frame Skia on video not done).

## 20:32 stream-e (E): story editor toolbar + sticker sheet (stage 2)
- components/story-editor.tsx: circular-icon toolbar (موسيقى، ملصقات، نص، تأثيرات، ذكر، رابط + رسم، سؤال). Overlays are now draggable (drag = move, tap = bigger, long press = delete). New overlay types in stories.overlays JSON: image (avatar/GIF/sticker url) and link (tappable in the viewer via Linking). No migration (overlays is already JSON).
- components/story-sticker-sheet.tsx: tabs ⭐ المفضلة + الأحدث (local, AsyncStorage), مشاعر (12 feeling groups), أفاتار (me + friends' profile pictures), GIF (Giphy trending + search; needs the existing giphy key), ستيكرات ونس (stickers table). Long press = favorite. lib/sticker-data.ts holds the data.
- Overlay removal of the old tint preview in the editor: the effect now shows through FilterLayers only.
