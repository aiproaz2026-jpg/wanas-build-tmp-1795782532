import { useMediaVersion } from "@/lib/media";
import { SoftBoundary } from "@/components/soft-boundary";
import { wanasShareText, wanasWebLink, wanasAppLink } from "@/lib/links";
import { getContentPref } from "@/lib/content-prefs";
import { fetchCaptions, cueAt, type Cue } from "@/lib/clip-captions";
import { IText } from "@/components/app-icon";
import React, { useRef, useState, useEffect } from "react";
import { ActivityIndicator, View, Text, StyleSheet, Modal, Image, PanResponder, Animated, Easing, useWindowDimensions } from "react-native";
import { reelBox, releaseDuration, swipeDecision } from "@/components/clip-geometry";
import { showSnack } from "@/lib/dialog";
import { shareWanas } from "@/lib/share";
import { Pressable } from "@/components/sound-pressable";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useVideoPlayer, VideoView } from "expo-video";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import * as ExpoLinking from "expo-linking";
import { colors } from "@/constants/wanas";
import { ReactionIcon } from "@/components/reaction-icon";
import { supabase } from "@/lib/supabase";
import { publicMediaUrl } from "@/lib/media";
import { RemixSheet } from "@/components/remix-sheet";
import { WhoReactedSheet } from "@/components/who-reacted-sheet";
import { ReactionPicker, type Anchor } from "@/components/ReactionPicker";
import { ReactionBurst } from "@/components/reaction-burst-reanimated";
import { reactions as REACTIONS, type ReactionType } from "@/constants/wanas";
import { playReactionSound } from "@/lib/reactions";
import { useVideoGuard } from "@/lib/use-video-guard";
import { VideoOptions } from "@/components/video-options";
import { QUALITY_OPTIONS, usePlaybackUrl, type Renditions } from "@/lib/video-renditions";
import { probeVideoDuration } from "@/lib/video-duration";
import { setMediaPrefs, useMediaPrefs } from "@/lib/media-prefs";
import { ShareSheet } from "@/components/share-sheet";
import { setAudioModeAsync } from "expo-audio";

import { themedStyles } from "@/lib/theme-runtime";
/**
 * اللقطات (فيديو) — القسم 24 من دليل الهوية.
 * - مقاسين: عمودي 9:16 / عادي 16:9 (تبديل بضغطة).
 * - وضع الصفاء: ضغطة مطولة تُخفي كل الأزرار حتى الحك.
 * - سرعة التشغيل: 0.5× / 1× / 1.5× / 2×.
 */
/** 00:00 — تنسيق وقت الفيديو */
function fmt(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export function ClipPlayer({
  uri,
  visible,
  onClose,
  label: labelProp,
  postId,
  onNext,
  onPrev,
  nextUri,
  prevUri,
  renditions,
  demoCounts,
  author: authorProp,
  authorId,
  views,
}: {
  author?: { name: string; avatar?: string | null };
  /** عدد المشاهدات لو معروف */
  views?: number;
  demoCounts?: { rx: number; comments: number };
  uri: string;
  visible: boolean;
  onClose: () => void;
  label?: string;
  /** نسخ 720/480 المخزّنة للمنشور (لو موجودة) لاختيار الجودة */
  renditions?: Renditions;
  /** لو متحدد: أزرار الإعجاب/التعليق/المشاركة/الحفظ بتشتغل على المنشور ده */
  postId?: string;
  /** صاحب المنشور — بيساعد شيت الخيارات يكمّل لو الصف نفسه مش مقروء للحساب */
  authorId?: string;
  /** تشغيل التالي تلقائيًا لما الفيديو يخلص (لو الأب مدّي التالي) */
  onNext?: () => void;
  /** سحب لتحت = الفيديو السابق */
  onPrev?: () => void;
  /** روابط الفيديو التالي والسابق للتحميل المسبق وإظهار أول لقطة أثناء السحب */
  nextUri?: string;
  prevUri?: string;
}) {
  useMediaVersion();
  const router = useRouter();
  // سحب رأسي زي ريلز: لفوق = التالي، لتحت = السابق (بيلتقط السحب بس، واللمسات العادية بتوصل للأزرار)
  const screen = useWindowDimensions();
  const swipeRef = useRef({ onNext, onPrev, h: screen.height });
  swipeRef.current = { onNext, onPrev, h: swipeRef.current.h };
  const ty = useRef(new Animated.Value(0)).current;
  const [cover, setCover] = useState<null | "next" | "prev">(null);
  const swipe = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dy) > 12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.4,
    onPanResponderMove: (_e, g) => {
      const r = swipeRef.current;
      if ((g.dy < 0 && !r.onNext) || (g.dy > 0 && !r.onPrev)) { ty.setValue(g.dy / 4); return; }
      ty.setValue(g.dy);
    },
    onPanResponderRelease: (_e, g) => {
      const r = swipeRef.current;
      const go = (dir: "next" | "prev") => {
        // المدة بتتحسب من المسافة المتبقية وسرعة الصباع، عشان الحركة تكمّل بنفس الإحساس زي ريلز
        Animated.timing(ty, { toValue: dir === "next" ? -r.h : r.h, duration: releaseDuration(r.h, g.dy, g.vy), easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => {
          setCover(dir);
          ty.setValue(0);
          if (dir === "next") r.onNext?.(); else r.onPrev?.();
        });
      };
      const d = swipeDecision(g.dy, g.vy, r.h);
      if (d === "next" && r.onNext) go("next");
      else if (d === "prev" && r.onPrev) go("prev");
      else Animated.spring(ty, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
    },
    onPanResponderTerminate: () => { Animated.spring(ty, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start(); },
  })).current;
  // مصادر الجيران بتتجمّد وقت الغطاء عشان أول لقطة تفضل ظاهرة لحد ما الفيديو الجديد يجهز
  const [nSrc, setNSrc] = useState("");
  const [pSrc, setPSrc] = useState("");
  useEffect(() => { if (!cover) { setNSrc(visible && nextUri ? nextUri : ""); setPSrc(visible && prevUri ? prevUri : ""); } }, [cover, nextUri, prevUri, visible]);
  useEffect(() => {
    if (!cover) return;
    // الغطاء بيتشال أول ما أول فريم للفيديو الجديد يتعرض (onFirstFrameRender)، وده احتياطي لو الحدث ما جاش
    const t = setTimeout(() => setCover(null), 1500);
    return () => clearTimeout(t);
  }, [cover]);
  const warm = (p: { muted: boolean; loop: boolean; play: () => void; pause: () => void; addListener: (e: string, f: (x: { status?: string }) => void) => unknown }) => {
    p.muted = true; p.loop = false;
    try { p.addListener("statusChange", (x) => { if (x?.status === "readyToPlay") { try { p.pause(); } catch { /* خلص */ } } }); } catch { /* مش متاح */ }
    p.play();
  };
  const nextP = useVideoPlayer(nSrc, (p) => warm(p as never));
  const prevP = useVideoPlayer(pSrc, (p) => warm(p as never));
  // اسم الرافع وتاريخ الرفع والعنوان فوق الفيديو: لو الأب ما مرّرهمش بنجيبهم من المنشور نفسه
  const [meta, setMeta] = useState<{ id: string; created_at: string; body: string | null; name: string | null; avatar: string | null } | null>(null);
  useEffect(() => {
    if (!postId || !visible) return;
    let alive = true;
    void (async () => {
      try {
        const { data } = await supabase.from("posts").select("created_at, body, profiles!posts_author_id_fkey(username, display_name, avatar_url)").eq("id", postId).maybeSingle();
        if (!alive || !data) return;
        const p = (data as unknown as { profiles?: { username?: string | null; display_name?: string | null; avatar_url?: string | null } | { username?: string | null; display_name?: string | null; avatar_url?: string | null }[] | null }).profiles;
        const pr = Array.isArray(p) ? p[0] : p;
        setMeta({ id: postId, created_at: String((data as { created_at: string }).created_at), body: (data as { body?: string | null }).body ?? null, name: pr?.display_name ?? pr?.username ?? null, avatar: pr?.avatar_url ? publicMediaUrl(pr.avatar_url) : null });
      } catch { /* بنكمّل بالمتاح */ }
    })();
    return () => { alive = false; };
  }, [postId, visible]);
  const m0 = meta && meta.id === postId ? meta : null;
  const author = authorProp ?? (m0?.name ? { name: m0.name, avatar: m0.avatar } : undefined);
  const label = labelProp || m0?.body || undefined;
  const dateText = m0?.created_at ? new Date(m0.created_at).toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" }) : "";
  const [mineR, setMineR] = useState<string | null>(null);
  const liked = mineR !== null;
  const [whoOpen, setWhoOpen] = useState(false);
  const [remixOpen, setRemixOpen] = useState(false);
  const [rxCount, setRxCount] = useState(demoCounts?.rx ?? 0);
  const [cmCount, setCmCount] = useState(demoCounts?.comments ?? 0);
  useEffect(() => {
    if (!postId || !visible || demoCounts) return;
    void supabase.from("comments").select("id", { count: "exact", head: true }).eq("post_id", postId).then(({ count }) => setCmCount(count ?? 0), () => undefined);
    void supabase.from("post_reactions").select("post_id", { count: "exact", head: true }).eq("post_id", postId).then(({ count }) => setRxCount(count ?? 0), () => undefined);
  }, [postId, visible, mineR]);
  // بث لحظي للمشاهدين التانيين: تفاعل/تعليق جديد على نفس الفيديو (broadcast، مش بيعتمد على إعدادات الداتابيز)
  const fxChRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const [fxBurst, setFxBurst] = useState<{ type: ReactionType; k: number } | null>(null);
  useEffect(() => {
    if (!postId || !visible || demoCounts) return undefined;
    const ch = supabase.channel(`clip-fx-${postId}`, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "fx" }, ({ payload }) => {
      const pl = (payload ?? {}) as { kind?: string; type?: string };
      void supabase.from("post_reactions").select("post_id", { count: "exact", head: true }).eq("post_id", postId).then(({ count }) => setRxCount(count ?? 0), () => undefined);
      void supabase.from("comments").select("id", { count: "exact", head: true }).eq("post_id", postId).then(({ count }) => setCmCount(count ?? 0), () => undefined);
      if (pl.kind === "react" && pl.type && (REACTIONS as readonly unknown[]).length) setFxBurst({ type: pl.type as ReactionType, k: Date.now() });
    }).subscribe();
    fxChRef.current = ch;
    return () => { fxChRef.current = null; void supabase.removeChannel(ch); };
  }, [postId, visible, demoCounts]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor>(null);
  const heartRef = useRef<View>(null);
  useEffect(() => {
    if (!postId) return;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data } = await supabase.from("post_reactions").select("reaction").eq("post_id", postId).eq("user_id", auth.user.id).maybeSingle();
      setMineR(data?.reaction ?? null);
    })();
  }, [postId]);
  const [saved, setSaved] = useState(false);
  // كل كليب جديد يبدأ نظيف: الحفظ والتفاعل والعدّادات متورّثش من اللي قبله
  useEffect(() => {
    setSaved(false); setMineR(null); setRxCount(demoCounts?.rx ?? 0); setCmCount(demoCounts?.comments ?? 0); setMeta(null);
    setPlaying(true); setPos(0); setDur(0);
    if (!postId) return;
    let alive = true;
    void (async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user || !alive) return;
        const { data } = await supabase.from("saves").select("post_id").eq("user_id", auth.user.id).eq("post_id", postId).maybeSingle();
        if (alive) setSaved(!!data);
      } catch { /* بنكمّل */ }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [interest, setInterest] = useState<"yes" | "no" | null>(null);
  const [portrait, setPortrait] = useState(true);
  const [purity, setPurity] = useState(false);
  const [purityHintOn, setPurityHintOn] = useState(false);
  useEffect(() => {
    if (!purity) { setPurityHintOn(false); return; }
    setPurityHintOn(true);
    const tm = setTimeout(() => setPurityHintOn(false), 2200);
    return () => clearTimeout(tm);
  }, [purity]);
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);
  // تجربة مشغّل زي FB/IG: ضغطة تشغّل/توقف، أزرار بتختفي لوحدها، شريط تقدم بيتسحب، تقديم/تأخير ١٠ ثواني.
  const [playing, setPlaying] = useState(true);
  const [controls, setControls] = useState(true);
  const [locked, setLocked] = useState(false);
  const [lockVisible, setLockVisible] = useState(true);
  const [centerHint, setCenterHint] = useState<null | "play" | "pause">(null);
  const centerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** ملء الشاشة: التحكم كله بيختفي، وبيرجع بلمسة على الشاشة (قرار المستخدم مش مؤقت). */
  const [immersive, setImmersive] = useState(false);
  /** عمود التفاعلات: ملزوق تحت (زي الريلز) فوق الكابشن/شريط التقدم بمسافة آمنة، ومش بيطلع فوق شريط الأدوات. */
  const [topBarBottom, setTopBarBottom] = useState(0);
  const [overlayH, setOverlayH] = useState(0);
  const [railH, setRailH] = useState(0);
  const [bottomH, setBottomH] = useState(0);
  const [ccOn, setCcOn] = useState(false);
  const [cues, setCues] = useState<Cue[] | null>(null);
  const [ccBusy, setCcBusy] = useState(false);
  useEffect(() => { setCues(null); setCcOn(false); }, [postId]);
  useEffect(() => {
    if (!visible || !postId || cues) return;
    void getContentPref("clips", "captions", false).then((on) => { if (on === true) void turnCc(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, postId]);
  async function turnCc(on: boolean) {
    if (!on) { setCcOn(false); return; }
    if (!postId) { showSnack("الترجمة للكليبات المنشورة بس"); return; }
    setCcOn(true);
    if (cues) return;
    setCcBusy(true);
    const c = await fetchCaptions(postId);
    setCcBusy(false);
    if (c === null) { setCcOn(false); showSnack("الترجمة مش متاحة دلوقتي، جرّب بعد شوية"); return; }
    setCues(c);
    if (!c.length) showSnack("مفيش كلام في الكليب ده يتترجم");
  }
  const [chromePeek, setChromePeek] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  const [barWidth, setBarWidth] = useState(0);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [dataSaver, setDataSaver] = useState(false);
  const [loopOn, setLoopOn] = useState(false);
  const [autoNext, setAutoNextState] = useState(false);
  useEffect(() => {
    void (async () => {
      const sp = Number(await getContentPref("clips", "speed", "1"));
      if ([1, 1.25, 1.5].includes(sp)) setSpeed(sp);
      const lp = await getContentPref("clips", "loop", false);
      setLoopOn(lp === true);
    })();
  }, []);
  useEffect(() => { void AsyncStorage.getItem("wanas:clip-autonext").then((v) => setAutoNextState(v === "1")).catch(() => undefined); }, []);
  const setAutoNext = (b: boolean) => { setAutoNextState(b); void AsyncStorage.setItem("wanas:clip-autonext", b ? "1" : "0").catch(() => undefined); if (b) setLoopOn(false); };
  const [sleepMin, setSleepMin] = useState(0);
  const [optsOpen, setOptsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // لو مفيش نسخ متمرّرة، بنجيبها من المنشور نفسه (music.rd) مرة واحدة
  const [rd, setRd] = useState<Renditions | undefined>(renditions);
  useEffect(() => {
    if (renditions || !postId || !visible) return;
    let alive = true;
    void (async () => {
      try {
        const { data } = await supabase.from("posts").select("music").eq("id", postId).maybeSingle();
        const m = ((data?.music ?? null) as { rd?: Renditions } | null)?.rd;
        if (alive && m) setRd(m);
      } catch { /* الفيديو بيكمّل بالأصلي */ }
    })();
    return () => { alive = false; };
  }, [renditions, postId, visible]);

  const prefs = useMediaPrefs();
  const playback = usePlaybackUrl(uri, renditions ?? rd);
  // نفس السبب: المدة من الملف لو المشغّل رجّع صفر
  useEffect(() => {
    const u = playback.url ?? uri;
    if (!u) return;
    let alive = true;
    void probeVideoDuration(u).then((d) => { if (alive && d > 0) setDur((prev) => (prev > 0 ? prev : d)); });
    return () => { alive = false; };
  }, [playback.url, uri]);
  const player = useVideoPlayer(visible ? playback.url ?? uri : "", (p) => {
    p.loop = false;
    p.muted = muted;
    p.playbackRate = speed;
    p.play();
  });
  useVideoGuard(player as never);

  // المصدر ممكن يتغيّر بعد ما المشغّل اتعمل (نسخة أعلى جودة أو رابط جه متأخر) — لازم نستبدله،
  // وإلا المشغّل يفضل على مصدر فاضي وتبان المدة 00:00 والفيديو مش بيلعب.
  const srcRef = useRef<string>(visible ? playback.url ?? uri : "");
  useEffect(() => {
    const want = visible ? playback.url ?? uri : "";
    if (!want || want === srcRef.current) return;
    srcRef.current = want;
    void (async () => {
      try { await player.replaceAsync(want); player.play(); setPlaying(true); } catch { /* بيكمّل */ }
    })();
  }, [playback.url, uri, visible, player]);

  // لو المدة فضلت صفر بعد التحميل، بنعيد تحميل نفس المصدر (٣ محاولات) وبعدها نسيبها.
  const srcTries = useRef(0);
  useEffect(() => { srcTries.current = 0; }, [playback.url, uri, visible]);
  useEffect(() => {
    if (!visible) return;
    const t = setInterval(() => {
      let d = 0;
      try { d = player.duration ?? 0; } catch { return; }
      if (d > 0) { srcTries.current = 0; return; }
      if (srcTries.current >= 3) return;
      const want = srcRef.current;
      if (!want) return;
      srcTries.current += 1;
      void (async () => {
        try { await player.replaceAsync(want); player.play(); setPlaying(true); } catch { /* المشغّل اتقفل */ }
      })();
    }, 2500);
    return () => clearInterval(t);
  }, [visible, player]);
  useEffect(() => {
    if (!visible || !autoNext || !onNext) return;
    const sub = (player as unknown as { addListener: (e: string, f: () => void) => { remove: () => void } }).addListener("playToEnd", () => onNext());
    return () => { try { sub.remove(); } catch { /* اتقفل */ } };
  }, [visible, autoNext, onNext, player]);

  useEffect(() => {
    if (!visible) return;
    const t = setInterval(() => {
      try {
        setPos(player.currentTime ?? 0);
        setDur((prev) => { const d = player.duration ?? 0; return d > 0 ? d : prev; });
      } catch {
        /* المشغّل اتقفل */
      }
    }, 500);
    return () => clearInterval(t);
  }, [visible, player]);

  // الأزرار والشريط العلوي بيفضلوا ظاهرين دايمًا (قرار المستخدم ٢ ديسمبر ٢٠٢٦):
  // مفيش إخفاء أوتوماتيك. الإخفاء بس لما هو يفعّل ملء الشاشة بنفسه.
  const wakeControls = React.useCallback(() => {
    setControls(true);
    if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; }
  }, []);

  // قفل الشاشة: اللمس كله يتعطّل ما عدا زرار القفل نفسه (زي تيك توك)
  // زرار القفل بس هو اللي بيظهر باللمس ويختفي لوحده بعد ٣ ثواني (قرار عبدالله ٥ ديسمبر ٢٠٢٦).
  // باقي التحكم يفضل ظاهر دايمًا (قرار ٢ ديسمبر ٢٠٢٦). وهو مقفول بيفضل ظاهر عشان ينفع يفتح.
  const hideLockSoon = React.useCallback(() => {
    if (lockTimer.current) clearTimeout(lockTimer.current);
    lockTimer.current = setTimeout(() => setLockVisible(false), 3000);
  }, []);
  const lockScreen = React.useCallback(() => {
    if (lockTimer.current) { clearTimeout(lockTimer.current); lockTimer.current = null; }
    setLocked(true);
    setLockVisible(true);
    setPurity(false);
    setPurityHintOn(false);
  }, []);
  const unlockScreen = React.useCallback(() => {
    setLocked(false);
    setLockVisible(true);
    wakeControls();
  }, [hideLockSoon, wakeControls]);

  useEffect(() => {
    if (visible && !purity) wakeControls();
    return () => {
      if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; }
    };
  }, [visible, purity, wakeControls]);

  // أي خروج من الشاشة بيرجّع التحكم ظاهر
  useEffect(() => { if (!visible) { setImmersive(false); setChromePeek(false); } }, [visible]);

  const showChrome = purity ? false : !immersive || chromePeek;

  const togglePlay = React.useCallback(() => {
    const wasPlaying = playing;
    try {
      if (wasPlaying) player.pause();
      else player.play();
      setPlaying(!wasPlaying);
    } catch {
      /* المشغّل اتقفل */
    }
    // علامة التشغيل/الإيقاف الكبيرة في نص الفيديو بتظهر باللمس وتختفي بعد ٣ ثواني (قرار ٥ ديسمبر ٢٠٢٦)
    setCenterHint(wasPlaying ? "pause" : "play");
    if (centerTimer.current) clearTimeout(centerTimer.current);
    centerTimer.current = setTimeout(() => setCenterHint(null), 3000);
    wakeControls();
  }, [playing, player, wakeControls]);

  const skip = React.useCallback(
    (delta: number) => {
      try {
        const next = Math.max(0, Math.min((player.duration ?? 0) || 0, (player.currentTime ?? 0) + delta));
        player.currentTime = next;
        setPos(next);
      } catch {
        /* المشغّل اتقفل */
      }
      wakeControls();
    },
    [player, wakeControls],
  );

  const seekTo = React.useCallback(
    (ratio: number) => {
      if (!dur) return;
      try {
        player.currentTime = Math.max(0, Math.min(dur, dur * ratio));
      } catch {
        /* المشغّل اتقفل */
      }
      wakeControls();
    },
    [dur, player, wakeControls],
  );

  const { width, height } = reelBox(screen.width, screen.height, portrait);
  swipeRef.current.h = height;

  const changeSpeed = (next: number) => setSpeed(next);
  const toggleMute = () => setMuted((v) => !v);

  // السرعة والكتم لازم يتطبقوا على المشغّل نفسه مش على الـ state بس
  useEffect(() => { try { player.playbackRate = speed; } catch { /* المشغّل اتقفل */ } }, [speed, player]);
  useEffect(() => { void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false }).catch(() => undefined); }, []);
  useEffect(() => { try { player.loop = loopOn && !autoNext; } catch { /* المشغّل اتقفل */ } }, [loopOn, autoNext, player]);
  useEffect(() => {
    if (!sleepMin) return;
    const t = setTimeout(() => { try { player.pause(); setPlaying(false); } catch { /* خلص */ } }, sleepMin * 60000);
    return () => clearTimeout(t);
  }, [sleepMin, player]);
  useEffect(() => { try { player.muted = muted; } catch { /* المشغّل اتقفل */ } }, [muted, player]);

  async function setReaction(type: ReactionType | null) {
    if (!postId) return;
    const was = mineR;
    setMineR(type);
    if (type) playReactionSound(type);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("الجلسة انتهت");
      const q = type === null
        ? await supabase.from("post_reactions").delete().eq("post_id", postId).eq("user_id", uid)
        : await supabase.from("post_reactions").upsert({ post_id: postId, user_id: uid, reaction: type }, { onConflict: "post_id,user_id" });
      if (q.error) throw q.error;
      void fxChRef.current?.send({ type: "broadcast", event: "fx", payload: { kind: type ? "react" : "unreact", type: type ?? "" } });
    } catch {
      setMineR(was);
    }
  }
  const toggleLike = () => setReaction(mineR ? null : "أحببته");
  function openPicker() {
    heartRef.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height });
      setPickerOpen(true);
    });
  }

  async function toggleSave() {
    if (!postId) return;
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;
    if (!uid) return;
    if (saved) {
      const { error: delErr } = await supabase.from("saves").delete().eq("user_id", uid).eq("post_id", postId);
      if (delErr) { showSnack("تعذّر الحفظ، جرّب تاني"); return; }
      setSaved(false);
    } else {
      const { error } = await supabase.from("saves").upsert({ user_id: uid, post_id: postId });
      if (error) { showSnack("تعذّر الحفظ، جرّب تاني"); return; }
      setSaved(true);
    }
  }
  function openComments() {
    if (!postId) return;
    onClose();
    router.push({ pathname: "/post/[id]", params: { id: postId } });
  }
  function sharePost() {
    if (postId) setShareOpen(true);
  }

  useEffect(() => () => { if (holdTimer.current) clearTimeout(holdTimer.current); if (lockTimer.current) clearTimeout(lockTimer.current); if (centerTimer.current) clearTimeout(centerTimer.current); }, []);

  function startPurity() {
    holdTimer.current = setTimeout(() => setPurity(true), 550);
  }
  function endPurity() {
    if (holdTimer.current) clearTimeout(holdTimer.current);
  }
  function cycleSpeed() {
    changeSpeed(speed === 1 ? 1.5 : speed === 1.5 ? 2 : speed === 2 ? 0.5 : 1);
  }

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} transparent>
      <View style={styles.backdrop}>
        <View style={[styles.videoWrap, { width, height }]} {...(locked ? {} : swipe.panHandlers)}>
          <Animated.View style={{ width, height, transform: [{ translateY: ty }] }}>
            {!!pSrc && (
              <View pointerEvents="none" style={{ position: "absolute", left: 0, top: -height, width, height, backgroundColor: "#000" }}>
                <VideoView player={prevP} style={{ width, height }} contentFit={portrait ? "cover" : "contain"} nativeControls={false} allowsPictureInPicture={false} />
              </View>
            )}
            {!!nSrc && (
              <View pointerEvents="none" style={{ position: "absolute", left: 0, top: height, width, height, backgroundColor: "#000" }}>
                <VideoView player={nextP} style={{ width, height }} contentFit={portrait ? "cover" : "contain"} nativeControls={false} allowsPictureInPicture={false} />
              </View>
            )}
            <VideoView
              player={player}
              style={{ width, height }}
              contentFit={portrait ? "cover" : "contain"}
              nativeControls={false}
              allowsPictureInPicture={false}
              onFirstFrameRender={() => setCover(null)}
            />
            {cover && (
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "#000" }]}>
                <VideoView player={cover === "next" ? nextP : prevP} style={{ width, height }} contentFit={portrait ? "cover" : "contain"} nativeControls={false} allowsPictureInPicture={false} />
              </View>
            )}
          </Animated.View>
          {/* طبقة اللمس خلف الأزرار (مش أب ليها) عشان أزرار الجنب تستجيب */}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (locked) return;
              setLockVisible(true);
              if (purity) { setPurity(false); wakeControls(); return; }
              if (immersive && !chromePeek) { setChromePeek(true); return; }
              if (immersive && chromePeek) { setChromePeek(false); return; }
              togglePlay();
            }}
            onLongPress={locked ? undefined : startPurity}
            onPressOut={endPurity}
            delayLongPress={300}
            accessibilityLabel="الفيديو"
          />

          {lockVisible && (
            <Pressable onPress={locked ? unlockScreen : lockScreen} hitSlop={14} style={[styles.lockPill, locked && styles.lockPillOn]} accessibilityLabel={locked ? "افتح القفل" : "اقفل الشاشة"} accessibilityState={{ selected: locked }}>
              <Ionicons name={locked ? "lock-closed" : "lock-open-outline"} size={17} color="#fff" />
              <Text style={styles.lockPillText}>{locked ? "مقفول" : "قفل"}</Text>
            </Pressable>
          )}

          {purity && purityHintOn && (
            <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 70, alignItems: "center" }}>
              <Text style={{ color: "#fff", backgroundColor: "rgba(0,0,0,0.5)", paddingHorizontal: 16, paddingVertical: 6, borderRadius: 16, overflow: "hidden", fontSize: 11.5, fontFamily: "Cairo_600SemiBold" }}>اضغط في أي مكان لإظهار الأزرار</Text>
            </View>
          )}
          {!purity && (
            <View
              style={[styles.overlay, !showChrome && styles.overlayGhost]}
              pointerEvents={showChrome && !locked ? "box-none" : "none"}
              onLayout={(e) => setOverlayH(Math.round(e.nativeEvent.layout.height))}
            >
              <View
                style={styles.topRow}
                onLayout={(e) => {
                  const { y, height } = e.nativeEvent.layout;
                  setTopBarBottom(Math.round(y + height));
                }}
              >
                <Pressable onPress={onClose} hitSlop={12}>
                  <Ionicons name="close" size={28} color="#fff" />
                </Pressable>
                <View style={{ flex: 1 }} />
                <Pressable onPress={() => setPortrait((v) => !v)} hitSlop={12} style={styles.iconBtn}>
                  <Text style={styles.iconLabel}>{portrait ? "9:16" : "16:9"}</Text>
                </Pressable>
                <Pressable
                  onPress={() => { setImmersive((v) => !v); setChromePeek(false); }}
                  hitSlop={12}
                  style={styles.iconBtn}
                  accessibilityLabel={immersive ? "اخرج من ملء الشاشة" : "ملء الشاشة"}
                >
                  <Ionicons name={immersive ? "contract-outline" : "expand-outline"} size={21} color="#fff" />
                </Pressable>
                <Pressable onPress={() => void turnCc(!ccOn)} hitSlop={12} style={[styles.iconBtn, ccOn && { backgroundColor: colors.gold }]} accessibilityLabel="الترجمة">
                  {ccBusy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="text" size={20} color={ccOn ? colors.ink : "#fff"} />}
                </Pressable>
                <Pressable onPress={toggleMute} hitSlop={12} style={styles.iconBtn}>
                  <Ionicons name={muted ? "volume-mute" : "volume-high"} size={20} color="#fff" />
                </Pressable>
                <Pressable onPress={cycleSpeed} hitSlop={12} style={styles.iconBtn}>
                  <Text style={styles.speed}>{speed}×</Text>
                </Pressable>
                <Pressable onPress={() => setOptsOpen(true)} hitSlop={12} style={styles.iconBtn}>
                  <Ionicons name="options-outline" size={20} color="#fff" />
                </Pressable>
              </View>

              {qualityOpen && (
                <View style={styles.qualityMenu}>
                  <Text style={styles.qualityTitle}>جودة العرض {playback.hasRenditions ? "" : "(الأصلي بس)"}</Text>
                  {QUALITY_OPTIONS.map((o) => (
                    <Pressable key={o.key} onPress={() => { void setMediaPrefs({ quality: o.key }); setQualityOpen(false); }} style={styles.moreItem} accessibilityRole="radio" accessibilityState={{ selected: prefs.quality === o.key }}>
                      <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 8 }}>{prefs.quality === o.key && <Ionicons name="checkmark" size={16} color={colors.goldText} />}<IText style={styles.moreText}>{o.label}</IText></View>
                    </Pressable>
                  ))}
                  <Text style={styles.qualityNote}>
                    {playback.hasRenditions
                      ? `بيتشغّل دلوقتي: ${playback.label}. النسخ المضغوطة بتتعمل عند الرفع، والأصل بيتفضل زي ما هو.`
                      : "الفيديو ده اترفع قبل ما نضيف النسخ المضغوطة، فبيتشغّل بالأصلي. أي فيديو جديد هيكون فيه 720p و480p."}
                  </Text>
                </View>
              )}

              {!!centerHint && (
                <Pressable style={styles.centerPlay} onPress={togglePlay} accessibilityLabel={centerHint === "play" ? "تشغيل" : "إيقاف مؤقت"}>
                  <Ionicons name={centerHint === "play" ? "play" : "pause"} size={30} color="#fff" style={{ marginLeft: centerHint === "play" ? 3 : 0 }} />
                </Pressable>
              )}

              <View
                style={[
                  styles.rightActions,
                  {
                    bottom: Math.max(
                      0,
                      overlayH > 0 && railH > 0
                        ? Math.min(bottomH + 38, overlayH - topBarBottom - 16 - railH)
                        : bottomH + 38,
                    ),
                  },
                ]}
                onLayout={(e) => setRailH(Math.round(e.nativeEvent.layout.height))}
              >
                <Pressable style={styles.action} onPress={() => void toggleLike()} onLongPress={openPicker} disabled={!postId} accessibilityLabel="إعجاب (اضغط مطوّلاً لباقي التفاعلات)">
                  <View ref={heartRef} collapsable={false}>
                    {mineR && mineR !== "أحببته" ? (
                      <ReactionIcon type={mineR} size={20} pop />
                    ) : (
                      <Ionicons name={liked ? "heart" : "heart-outline"} size={20} color={liked ? colors.red : "#fff"} />
                    )}
                  </View>
                </Pressable>
                {rxCount > 0 && (
                  <Pressable onPress={() => setWhoOpen(true)} hitSlop={8} accessibilityLabel="مين تفاعل" style={{ marginTop: -8 }}>
                    <Text style={styles.rxCount}>{rxCount >= 1000 ? (rxCount / 1000).toFixed(1) + "K" : rxCount}</Text>
                  </Pressable>
                )}
                <Pressable style={styles.action} onPress={openComments} disabled={!postId} accessibilityLabel="التعليقات">
                  <Ionicons name="chatbubble-outline" size={20} color="#fff" />
                </Pressable>
                {cmCount > 0 && <Text style={[styles.rxCount, { marginTop: -8 }]}>{cmCount}</Text>}
                <Pressable style={styles.action} onPress={() => setRemixOpen(true)} disabled={!postId} accessibilityLabel="ريميكس">
                  <Ionicons name="swap-horizontal" size={20} color="#fff" />
                </Pressable>
                <Text style={[styles.rxCount, { marginTop: -8 }]}>ريمكس</Text>
                <Pressable style={styles.action} onPress={() => void toggleSave()} disabled={!postId} accessibilityLabel="حفظ">
                  <Ionicons name={saved ? "bookmark" : "bookmark-outline"} size={20} color={saved ? colors.gold : "#fff"} />
                </Pressable>
                <Text style={[styles.rxCount, { marginTop: -8 }]}>حفظ</Text>
                <Pressable style={styles.action} onPress={() => setOptsOpen(true)} accessibilityLabel="خيارات الفيديو">
                  <Ionicons name="ellipsis-horizontal" size={20} color="#fff" />
                </Pressable>
              </View>

              {fxBurst && <ReactionBurst key={fxBurst.k} type={fxBurst.type} x={screen.width - 60} y={screen.height * 0.55} onDone={() => setFxBurst(null)} />}
              <View style={styles.bottomBox} onLayout={(e) => setBottomH(Math.round(e.nativeEvent.layout.height))}>
              <View pointerEvents="none">
                {!!author && (
                  <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 10, marginBottom: 8 }}>
                    <View style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: colors.gold, backgroundColor: "#1d1b26", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                      {author.avatar ? <Image source={{ uri: author.avatar }} style={{ width: "100%", height: "100%" }} /> : <Text style={{ color: "#fff", fontFamily: "Cairo_700Bold", fontSize: 16 }}>{author.name.slice(0, 1)}</Text>}
                    </View>
                    <View><Text style={{ color: "#fff", fontFamily: "Cairo_700Bold", fontSize: 15 }}>{author.name}</Text>{!!dateText && <Text style={{ color: "rgba(255,255,255,0.8)", fontSize: 11.5 }}>{dateText}</Text>}</View>
                  </View>
                )}
                {!!label && <Text style={styles.caption} numberOfLines={2}>{label}</Text>}
                
              </View>
              <View>
                {ccOn && !!cues?.length && !!cueAt(cues, pos) && (
                  <View style={{ alignSelf: "center", maxWidth: "92%", backgroundColor: "rgba(0,0,0,0.62)", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6, marginBottom: 8 }} pointerEvents="none">
                    <Text style={{ color: "#fff", fontSize: 15, fontFamily: "Cairo_700Bold", textAlign: "center" }}>{cueAt(cues, pos)}</Text>
                  </View>
                )}
                <View style={styles.progressRow}>
                  <Text style={styles.timeText}>{fmt(pos)}</Text>
                  <Pressable
                    style={styles.bar}
                    onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
                    onPress={(e) => {
                      const x = e.nativeEvent.locationX;
                      if (barWidth > 0) seekTo(x / barWidth);
                    }}
                    accessibilityLabel="شريط التقدم"
                  >
                    <View style={styles.barTrack} />
                    <View style={[styles.barFill, { width: dur ? `${Math.min(100, (pos / dur) * 100)}%` : "0%" }]} />
                  </Pressable>
                  <Text style={styles.timeText}>{fmt(dur)}</Text>
                  <Pressable onPress={() => skip(-10)} hitSlop={8} style={styles.skipBtn} accessibilityLabel="رجّع ١٠ ثواني">
                    <Ionicons name="play-back" size={18} color="#fff" />
                  </Pressable>
                  <Pressable onPress={() => skip(10)} hitSlop={8} style={styles.skipBtn} accessibilityLabel="قدّم ١٠ ثواني">
                    <Ionicons name="play-forward" size={18} color="#fff" />
                  </Pressable>
                </View>
              </View>

              </View>
            </View>
          )}
        </View>
      </View>
      {!!postId && <RemixSheet visible={remixOpen} postId={postId} authorName={label} title={label} onClose={() => setRemixOpen(false)} />}
      {!!postId && <WhoReactedSheet visible={whoOpen} postId={postId} onClose={() => setWhoOpen(false)} />}
      <ReactionPicker visible={pickerOpen} onClose={() => setPickerOpen(false)} onSelect={(t) => void setReaction(t)} anchor={anchor} current={mineR as ReactionType | null} />
      <VideoOptions visible={optsOpen} postId={postId} mediaUrl={uri} authorId={authorId} onClose={() => setOptsOpen(false)} ctl={{ speed, setSpeed, loop: loopOn, setLoop: setLoopOn, dataSaver, setDataSaver, sleepMin, setSleepMin, purity, setPurity, autoNext, setAutoNext, hasNext: !!onNext, onNotInterested: onClose, onClose }} />
      <SoftBoundary name="ShareSheet"><ShareSheet visible={shareOpen} target={postId ? { kind: "post", id: postId, authorName: label, body: label, mediaUrl: uri, mediaType: "video" } : null} onClose={() => setShareOpen(false)} /></SoftBoundary>
    </Modal>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "center" },
  videoWrap: { overflow: "hidden", borderRadius: 8, backgroundColor: "#000" },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, padding: 14, justifyContent: "space-between" },
  topRow: { flexDirection: "row-reverse", alignItems: "center", gap: 12 },
  iconBtn: { alignItems: "center", gap: 2 },
  iconLabel: { color: "#fff", fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  lockPillOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  lockPill: { position: "absolute", right: 12, top: "45%", zIndex: 40, elevation: 12, flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: "rgba(0,0,0,0.5)", borderWidth: 1, borderColor: "rgba(255,255,255,0.4)", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20 },
  lockPillText: { color: "#fff", fontSize: 11.5, fontFamily: "Cairo_600SemiBold" },
  speed: { color: "#fff", fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  overlayGhost: { opacity: 0 },
  centerPlay: { position: "absolute", top: "45%", alignSelf: "center", width: 62, height: 62, borderRadius: 31, backgroundColor: "rgba(0,0,0,0.38)", borderWidth: 1.5, borderColor: "rgba(255,255,255,0.55)", alignItems: "center", justifyContent: "center" },
  progressRow: { direction: "ltr", flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  bar: { flex: 1, height: 22, justifyContent: "center" },
  barTrack: { height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.35)" },
  barFill: { position: "absolute", height: 3, borderRadius: 2, backgroundColor: colors.goldText },
  timeText: { color: "#fff", fontSize: 11, fontFamily: "Cairo_600SemiBold", minWidth: 36, textAlign: "center" },
  skipBtn: { padding: 4 },
  qualityMenu: { position: "absolute", top: 46, right: 12, backgroundColor: "rgba(20,20,26,0.96)", borderRadius: 14, paddingVertical: 6, paddingHorizontal: 10, maxWidth: 260, gap: 2, zIndex: 10 },
  qualityTitle: { color: colors.goldText, fontSize: 12, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right", paddingVertical: 4 },
  qualityNote: { color: "#B9B9C4", fontSize: 10, textAlign: "right", paddingVertical: 6, lineHeight: 15 },
  bottomBox: { position: "absolute", left: 14, right: 14, bottom: 18 },
  rightActions: { position: "absolute", left: 12, bottom: 150, alignItems: "center", gap: 8 },
  action: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(24,22,32,0.82)", borderWidth: 1, borderColor: "rgba(255,255,255,0.18)", shadowColor: "#000", shadowOpacity: 0.5, shadowRadius: 4, elevation: 4, alignItems: "center", justifyContent: "center" },
  moreMenu: { position: "absolute", left: 52, bottom: 0, backgroundColor: "rgba(20,20,26,0.95)", borderRadius: 12, paddingVertical: 4, minWidth: 110 },
  moreItem: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14 },
  moreText: { color: "#fff", fontSize: 13, textAlign: "right" },
  caption: { color: "#fff", fontSize: 14, textAlign: "right", marginBottom: 4 },
  rxCount: { color: "#fff", fontSize: 11, fontFamily: "Cairo_700Bold", textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 4 },
  purityHint: { color: "rgba(255,255,255,0.55)", fontSize: 11, textAlign: "center", marginBottom: 6 },
})));