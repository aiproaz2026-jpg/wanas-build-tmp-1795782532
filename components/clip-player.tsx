import { SoftBoundary } from "@/components/soft-boundary";
import { wanasShareText, wanasWebLink, wanasAppLink } from "@/lib/links";
import { getContentPref } from "@/lib/content-prefs";
import { fetchCaptions, cueAt, type Cue } from "@/lib/clip-captions";
import { IText } from "@/components/app-icon";
import React, { useRef, useState, useEffect } from "react";
import { ActivityIndicator, View, Text, StyleSheet, Modal, Image, PanResponder, Animated, Easing, useWindowDimensions, ScrollView } from "react-native";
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
import { reactions as REACTIONS, type ReactionType } from "@/constants/wanas";
import { playReactionSound } from "@/lib/reactions";
import { useVideoGuard } from "@/lib/use-video-guard";
import { VideoOptions } from "@/components/video-options";
import { QUALITY_OPTIONS, usePlaybackUrl, type Renditions } from "@/lib/video-renditions";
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
/** مدة بالساعات:الدقايق:الثواني (1:04:20) — ومن غير فيمتو ثانية. */
function fmt(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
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
  /** تشغيل التالي تلقائيًا لما الفيديو يخلص (لو الأب مدّي التالي) */
  onNext?: () => void;
  /** سحب لتحت = الفيديو السابق */
  onPrev?: () => void;
  /** روابط الفيديو التالي والسابق للتحميل المسبق وإظهار أول لقطة أثناء السحب */
  nextUri?: string;
  prevUri?: string;
}) {
  const router = useRouter();
  // سحب رأسي زي ريلز: لفوق = التالي، لتحت = السابق (بيلتقط السحب بس، واللمسات العادية بتوصل للأزرار)
  const screen = useWindowDimensions();
  // الشريط الغامق وخانة التعليق تحت الإطار (مش فوق الفيديو) — مقاسات ثابتة
  const BAR_H = 104, COMPOSER_H = 84;
  const videoH = Math.max(240, screen.height - BAR_H - COMPOSER_H - 40);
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
  /** ملء الشاشة: التحكم كله بيختفي، وبيرجع بلمسة على الشاشة (قرار المستخدم مش مؤقت). */
  const [immersive, setImmersive] = useState(false);
  useEffect(() => { void AsyncStorage.getItem("wanas:clip-fullscreen").then((v) => { if (v === "1") setImmersive(true); }).catch(() => undefined); }, []);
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
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionList, setMentionList] = useState<{ id: string; username: string; display_name: string | null }[]>([]);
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
  const player = useVideoPlayer(visible ? playback.url ?? uri : "", (p) => {
    p.loop = false;
    p.muted = muted;
    p.playbackRate = speed;
    p.play();
  });
  useVideoGuard(player as never);
  useEffect(() => {
    if (!visible || !autoNext || !onNext) return;
    const sub = (player as unknown as { addListener: (e: string, f: () => void) => { remove: () => void } }).addListener("playToEnd", () => onNext());
    return () => { try { sub.remove(); } catch { /* اتقفل */ } };
  }, [visible, autoNext, onNext, player]);

  useEffect(() => {
    if (!visible) return;
    const sub = (player as unknown as { addListener: (e: string, f: () => void) => { remove: () => void } }).addListener("playToEnd", () => setAtEnd(true));
    return () => { try { sub.remove(); } catch { /* اتقفل */ } };
  }, [visible, player, uri]);

  useEffect(() => { if (!visible) setAtEnd(false); }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const t = setInterval(() => {
      try {
        setPos(player.currentTime ?? 0);
        setDur(player.duration ?? 0);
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

  useEffect(() => {
    if (visible && !purity) wakeControls();
    return () => {
      if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; }
    };
  }, [visible, purity, wakeControls]);

  // أي خروج من الشاشة بيرجّع التحكم ظاهر
  useEffect(() => { if (!visible) { setImmersive(false); setChromePeek(false); } }, [visible]);

  const showChrome = purity ? false : !immersive;

  const [flash, setFlash] = useState<{ kind: "play" | "pause" | "fwd" | "back"; id: number } | null>(null);
  const [atEnd, setAtEnd] = useState(false);
  const tapRef = useRef({ t: 0 });
  const showFlash = React.useCallback((kind: "play" | "pause" | "fwd" | "back") => {
    setFlash({ kind, id: Date.now() });
    setTimeout(() => setFlash((f) => (f && Date.now() - f.id >= 600 ? null : f)), 700);
  }, []);

  const togglePlay = React.useCallback(() => {
    try {
      if (playing) player.pause();
      else player.play();
      setPlaying(!playing);
    } catch {
      /* المشغّل اتقفل */
    }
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
  const viewsLabel = typeof views === "number" ? (views >= 1000 ? (views / 1000).toFixed(1) + "K" : String(views)) : "مشاهدات";

  // منشن: بنختار شخص ونكتب منشن على الريل/الستوري كتعليق حقيقي
  async function openMention() {
    setMentionOpen(true);
    const { data } = await supabase.from("profiles").select("id, username, display_name").order("created_at", { ascending: false }).limit(40);
    setMentionList((data ?? []) as { id: string; username: string; display_name: string | null }[]);
  }
  async function sendMention(u: { username: string }) {
    setMentionOpen(false);
    if (!postId) return;
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;
    if (!uid) return;
    const { error } = await supabase.from("comments").insert({ post_id: postId, author_id: uid, body: `@${u.username}` });
    showSnack(error ? "تعذّر المنشن، جرّب تاني" : `تم منشن @${u.username}`);
  }

  function sharePost() {
    if (postId) setShareOpen(true);
  }

  useEffect(() => () => { if (holdTimer.current) clearTimeout(holdTimer.current); }, []);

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
        <View style={[styles.videoWrap, { width, height: videoH }]} {...swipe.panHandlers}>
          <Animated.View style={{ width, height: videoH, transform: [{ translateY: ty }] }}>
            {!!pSrc && (
              <View pointerEvents="none" style={{ position: "absolute", left: 0, top: -videoH, width, height: videoH, backgroundColor: "#000" }}>
                <VideoView player={prevP} style={{ width, height: videoH }} contentFit={portrait ? "cover" : "contain"} nativeControls={false} allowsPictureInPicture={false} />
              </View>
            )}
            {!!nSrc && (
              <View pointerEvents="none" style={{ position: "absolute", left: 0, top: videoH, width, height: videoH, backgroundColor: "#000" }}>
                <VideoView player={nextP} style={{ width, height: videoH }} contentFit={portrait ? "cover" : "contain"} nativeControls={false} allowsPictureInPicture={false} />
              </View>
            )}
            <VideoView
              player={player}
              style={{ width, height: videoH }}
              contentFit={portrait ? "cover" : "contain"}
              nativeControls={false}
              allowsPictureInPicture={false}
              onFirstFrameRender={() => setCover(null)}
            />
            {cover && (
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "#000" }]}>
                <VideoView player={cover === "next" ? nextP : prevP} style={{ width, height: videoH }} contentFit={portrait ? "cover" : "contain"} nativeControls={false} allowsPictureInPicture={false} />
              </View>
            )}
          </Animated.View>
          {/* طبقة اللمس خلف الأزرار (مش أب ليها) عشان أزرار الجنب تستجيب */}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={(e) => {
              // ملء الشاشة: الدوسة بتشغّل/توقف بس — الواجهة مش بترجع
              if (purity) { setPurity(false); wakeControls(); return; }
              const now = Date.now();
              const x = e.nativeEvent.locationX;
              if (now - tapRef.current.t < 300) {
                tapRef.current.t = 0;
                // دوسة مزدوجة: يمين = قدّم ١٠ · شمال = رجّع ١٠
                if (x > width / 2) { skip(10); showFlash("fwd"); } else { skip(-10); showFlash("back"); }
                return;
              }
              tapRef.current.t = now;
              showFlash(playing ? "pause" : "play");
              togglePlay();
            }}
            onLongPress={startPurity}
            onPressOut={endPurity}
            delayLongPress={300}
            accessibilityLabel="الفيديو"
          />

          {atEnd && (
            <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: 120, alignItems: "center", zIndex: 26 }}>
              <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: "rgba(0,0,0,0.62)", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10 }}>
                <Pressable onPress={() => skip(-10)} hitSlop={8} accessibilityLabel="رجّع ١٠ ثواني"><Ionicons name="play-back" size={20} color="#fff" /></Pressable>
                <Pressable
                  onPress={() => { try { player.currentTime = 0; player.play(); setPlaying(true); } catch { /* اتقفل */ } setAtEnd(false); }}
                  style={{ flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 }}
                  accessibilityRole="button"
                  accessibilityLabel="إعادة التشغيل"
                >
                  <Ionicons name="refresh" size={17} color={colors.ink} />
                  <Text style={{ color: colors.ink, fontSize: 12.5, fontFamily: "Cairo_700Bold" }}>إعادة التشغيل</Text>
                </Pressable>
                <Pressable onPress={() => skip(10)} hitSlop={8} accessibilityLabel="قدّم ١٠ ثواني"><Ionicons name="play-forward" size={20} color="#fff" /></Pressable>
              </View>
            </View>
          )}

          {!!flash && (
            <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", zIndex: 25 }}>
              <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" }}>
                <Ionicons
                  name={flash.kind === "play" ? "play" : flash.kind === "pause" ? "pause" : flash.kind === "fwd" ? "play-forward" : "play-back"}
                  size={34}
                  color="#fff"
                />
              </View>
            </View>
          )}

          {immersive && !purity && (
            <Pressable
              onPress={() => { setImmersive(false); void AsyncStorage.setItem("wanas.clip.fullscreen", "0").catch(() => undefined); wakeControls(); }}
              hitSlop={14}
              style={{ position: "absolute", top: 16, right: 16, width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", zIndex: 30 }}
              accessibilityRole="button"
              accessibilityLabel="خروج من العرض الكامل"
              testID="clip-exit-fullscreen"
            >
              <Ionicons name="close" size={22} color="#fff" />
            </Pressable>
          )}

          {purity && purityHintOn && (
            <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 70, alignItems: "center" }}>
              <Text style={{ color: "#fff", backgroundColor: "rgba(0,0,0,0.5)", paddingHorizontal: 16, paddingVertical: 6, borderRadius: 16, overflow: "hidden", fontSize: 11.5, fontFamily: "Cairo_600SemiBold" }}>اضغط في أي مكان لإظهار الأزرار</Text>
            </View>
          )}
          {!purity && (
            <View style={[styles.overlay, !showChrome && styles.overlayGhost]} pointerEvents={showChrome ? "box-none" : "none"}>
              <View style={styles.topRow}>
                <Pressable onPress={onClose} hitSlop={12}>
                  <Ionicons name="close" size={28} color="#fff" />
                </Pressable>
                <View style={{ flex: 1 }} />
                <Pressable onPress={() => setPortrait((v) => !v)} hitSlop={12} style={styles.iconBtn}>
                  <Text style={styles.iconLabel}>{portrait ? "9:16" : "16:9"}</Text>
                </Pressable>
                <Pressable
                  onPress={() => { setImmersive((v) => { const n = !v; void AsyncStorage.setItem("wanas:clip-fullscreen", n ? "1" : "0").catch(() => undefined); return n; }); setChromePeek(false); }}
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

              {!playing && (
                <Pressable style={styles.centerPlay} onPress={togglePlay} accessibilityLabel="تشغيل">
                  <Ionicons name="play" size={30} color="#fff" style={{ marginLeft: 3 }} />
                </Pressable>
              )}

              <View style={styles.bottomBox}>
              <View pointerEvents="none">
                {!!author && (
                  <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 10, marginBottom: 8 }}>
                    <View style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: colors.gold, backgroundColor: "#1d1b26", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                      {author.avatar ? <Image source={{ uri: author.avatar }} style={{ width: "100%", height: "100%" }} /> : <Text style={{ color: "#fff", fontFamily: "Cairo_700Bold", fontSize: 16 }}>{author.name.slice(0, 1)}</Text>}
                    </View>
                    <View><Text style={{ color: "#fff", fontFamily: "Cairo_700Bold", fontSize: 15 }}>{author.name}</Text>{!!dateText && <Text style={{ color: "rgba(255,255,255,0.8)", fontSize: 11.5 }}>{dateText}</Text>}</View>
                  </View>
                )}
                {!!label && <Text style={styles.caption} numberOfLines={4}>{label}</Text>}
                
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
      {/* الشريط الغامق برّه إطار الفيديو: تفاعل (ضغطة مطولة تفتح الباقي) · مشاهدين · تعليق · مشاركة · منشن */}
      {!immersive && !purity && (<View style={[styles.bottomBar, { top: videoH + 8, width: width - 24 }]}>
        <Pressable style={styles.barItem} onPress={() => void toggleLike()} onLongPress={openPicker} disabled={!postId} accessibilityLabel="تفاعل (اضغط مطوّلاً لباقي التفاعلات)">
          <View ref={heartRef} collapsable={false}>
            {mineR && mineR !== "أحببته" ? <ReactionIcon type={mineR} size={26} pop /> : <Ionicons name={liked ? "heart" : "heart-outline"} size={26} color={liked ? colors.gold : "#fff"} />}
          </View>
          <Text style={[styles.barLabel, liked && { color: colors.gold }]}>{rxCount >= 1000 ? (rxCount / 1000).toFixed(1) + "K" : rxCount}</Text>
        </Pressable>
        <Pressable style={styles.barItem} onPress={() => setWhoOpen(true)} accessibilityLabel="المشاهدين">
          <Ionicons name="eye-outline" size={25} color="#fff" />
          <Text style={styles.barLabel}>{viewsLabel}</Text>
        </Pressable>
        <Pressable style={styles.barItem} onPress={openComments} disabled={!postId} accessibilityLabel="التعليقات">
          <Ionicons name="chatbubble-outline" size={24} color="#fff" />
          <Text style={styles.barLabel}>{cmCount >= 1000 ? (cmCount / 1000).toFixed(1) + "K" : cmCount}</Text>
        </Pressable>
        <Pressable style={styles.barItem} onPress={sharePost} disabled={!postId} accessibilityLabel="مشاركة">
          <Ionicons name="arrow-redo-outline" size={25} color="#fff" />
          <Text style={styles.barLabel}>مشاركة</Text>
        </Pressable>
        <Pressable style={styles.barItem} onPress={() => void openMention()} disabled={!postId} accessibilityLabel="منشن شخص">
          <Ionicons name="at-outline" size={25} color="#fff" />
          <Text style={styles.barLabel}>منشن</Text>
        </Pressable>
      </View>)}
      {!immersive && !purity && (<Pressable style={[styles.composerBar, { top: videoH + BAR_H + 20, width: width - 24 }]} onPress={openComments} accessibilityLabel="اكتب تعليقك">
        <Text style={styles.composerPh}>اكتب تعليقك…</Text>
      </Pressable>)}
      <Modal visible={mentionOpen} transparent animationType="slide" onRequestClose={() => setMentionOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)" }} onPress={() => setMentionOpen(false)}>
          <Pressable style={{ position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "62%", backgroundColor: "#14141A", borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16 }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: "#fff", fontFamily: "Cairo_700Bold", fontSize: 16, textAlign: "right", marginBottom: 10 }}>منشن شخص</Text>
            <ScrollView>
              {mentionList.length === 0 && <Text style={{ color: "rgba(255,255,255,0.5)", textAlign: "right", paddingVertical: 12 }}>بيحمّل…</Text>}
              {mentionList.map((u) => (
                <Pressable key={u.id} onPress={() => void sendMention(u)} style={{ minHeight: 48, justifyContent: "center", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "rgba(255,255,255,0.08)" }}>
                  <Text style={{ color: "#fff", textAlign: "right", fontFamily: "Cairo_600SemiBold" }}>{u.display_name ?? u.username}<Text style={{ color: "rgba(255,255,255,0.45)" }}>  @{u.username}</Text></Text>
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
      {!!postId && <RemixSheet visible={remixOpen} postId={postId} authorName={label} title={label} onClose={() => setRemixOpen(false)} />}
      {!!postId && <WhoReactedSheet visible={whoOpen} postId={postId} onClose={() => setWhoOpen(false)} />}
      <ReactionPicker visible={pickerOpen} onClose={() => setPickerOpen(false)} onSelect={(t) => void setReaction(t)} anchor={anchor} current={mineR as ReactionType | null} />
      <VideoOptions visible={optsOpen} postId={postId} onClose={() => setOptsOpen(false)} ctl={{ speed, setSpeed, loop: loopOn, setLoop: setLoopOn, dataSaver, setDataSaver, sleepMin, setSleepMin, purity: immersive, setPurity: (b: boolean) => { setImmersive(b); void AsyncStorage.setItem("wanas:clip-fullscreen", b ? "1" : "0").catch(() => undefined); }, autoNext, setAutoNext, hasNext: !!onNext, onNotInterested: onClose, onClose }} />
      <SoftBoundary name="ShareSheet"><ShareSheet visible={shareOpen} target={postId ? { kind: "post", id: postId, authorName: label, body: label, mediaUrl: uri, mediaType: "video" } : null} onClose={() => setShareOpen(false)} /></SoftBoundary>
    </Modal>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "flex-start", paddingTop: 6 },
  videoWrap: { overflow: "hidden", borderRadius: 8, backgroundColor: "#000" },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, padding: 14, justifyContent: "space-between" },
  topRow: { flexDirection: "row-reverse", alignItems: "center", gap: 12 },
  iconBtn: { alignItems: "center", gap: 2 },
  iconLabel: { color: "#fff", fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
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
  rightActions: { position: "absolute", left: 12, bottom: 176, alignItems: "center", gap: 12 },
  action: { width: 52, height: 52, borderRadius: 26, backgroundColor: "rgba(24,22,32,0.82)", borderWidth: 1, borderColor: "rgba(255,255,255,0.18)", shadowColor: "#000", shadowOpacity: 0.5, shadowRadius: 4, elevation: 4, alignItems: "center", justifyContent: "center" },
  moreMenu: { position: "absolute", left: 52, bottom: 0, backgroundColor: "rgba(20,20,26,0.95)", borderRadius: 12, paddingVertical: 4, minWidth: 110 },
  moreItem: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14 },
  moreText: { color: "#fff", fontSize: 13, textAlign: "right" },
  caption: { color: "#fff", fontSize: 14, textAlign: "right", marginBottom: 4 },
  rxCount: { color: "#fff", fontSize: 12, fontFamily: "Cairo_700Bold", textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 4 },
  bottomBar: { position: "absolute", alignSelf: "center", height: 96, borderRadius: 22, backgroundColor: "#14141A", borderWidth: 1, borderColor: "rgba(255,255,255,0.07)", flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-around", paddingHorizontal: 10 },
  barItem: { alignItems: "center", justifyContent: "center", gap: 6, minWidth: 58, minHeight: 68 },
  barLabel: { color: "rgba(255,255,255,0.72)", fontSize: 12, fontFamily: "Cairo_600SemiBold" },
  composerBar: { position: "absolute", alignSelf: "center", height: 62, borderRadius: 31, backgroundColor: "#17171E", borderWidth: 1, borderColor: "rgba(255,255,255,0.09)", alignItems: "center", justifyContent: "center", paddingHorizontal: 22 },
  composerPh: { color: "rgba(255,255,255,0.45)", fontSize: 15, fontFamily: "Cairo_600SemiBold", alignSelf: "flex-end" },
  purityHint: { color: "rgba(255,255,255,0.55)", fontSize: 11, textAlign: "center", marginBottom: 6 },
})));