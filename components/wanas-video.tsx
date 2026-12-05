import { getContentPref } from "@/lib/content-prefs";
import { useVideoGuard } from "@/lib/use-video-guard";
import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { isPictureInPictureSupported, useVideoPlayer, VideoView } from "expo-video";
import { supabase } from "@/lib/supabase";
import { Alert } from "react-native";
import { setAudioModeAsync } from "expo-audio";
import * as SecureStore from "expo-secure-store";
import { colors } from "@/constants/wanas";
import { probeVideoDuration } from "@/lib/video-duration";
import { publicMediaUrl } from "@/lib/media";
import { ClipPlayer } from "@/components/clip-player";
import { themedStyles } from "@/lib/theme-runtime";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS } from "react-native-reanimated";

const SPEEDS = [0.5, 1, 1.5, 2];
const MUTE_KEY = "wanas_video_muted_v1";

function fmt(s: number) {
  const t = Math.max(0, Math.floor(s || 0));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/**
 * مشغّل ونس — واحد لكل الأماكن (الأخبار، الفيديو، الملف). الصوت شغّال افتراضيًا (بيفتكر اختيارك)،
 * تشغيل/إيقاف بلمسة، شريط تقدّم بالوقت، سرعة، تكرار، إعادة، وملء الشاشة.
 */
export function WanasVideo({
  url,
  postId,
  authorId,
  label,
  onMore,
  autoPlay = false,
  autoMuted = false,
  onEnd,
  onCleanChange,
}: {
  url: string;
  postId?: string;
  authorId?: string;
  label?: string;
  onMore?: () => void;
  autoPlay?: boolean;
  /** تشغيل تلقائي كتم: أول ضغطة بتفتح الصوت. */
  autoMuted?: boolean;
  /** لما الفيديو يخلص (للتشغيل التالي التلقائي). */
  onEnd?: () => void;
  /** لما العرض النظيف يتفتح/يتقفل — الكارت بيخفي بيه الكابشن وأزرار التفاعل. */
  onCleanChange?: (clean: boolean) => void;
}) {
  const player = useVideoPlayer(url, (p) => {
    p.loop = false;
    p.muted = autoMuted;
    p.volume = 1;
  });
  const guardBox = useRef<View>(null);
  const [vRatio, setVRatio] = useState<number | null>(null);
  useEffect(() => {
    const sub = (player as unknown as { addListener: (e: string, cb: (ev: { availableVideoTracks?: { size?: { width: number; height: number } }[] }) => void) => { remove: () => void } })
      .addListener("sourceLoad", (ev) => {
        const sz = ev.availableVideoTracks?.[0]?.size;
        if (sz && sz.width > 0 && sz.height > 0) setVRatio(Math.max(0.5, Math.min(1.9, sz.width / sz.height)));
      });
    return () => { try { sub.remove(); } catch { /* المشغّل اتحرر */ } };
  }, [player]);
  useVideoGuard(player as never, guardBox);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(autoMuted);
  const [silentAuto, setSilentAuto] = useState(autoMuted);
  const [loop, setLoop] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  // بعض الفيديوهات المشغّل بيرجّع مدتها صفر على أندرويد (الـ moov في آخر الملف)،
  // فبنقرا المدة من بايتات الملف نفسها مرة واحدة.
  useEffect(() => {
    if (dur > 0 || !url) return;
    let alive = true;
    void probeVideoDuration(url).then((d) => { if (alive && d > 0) setDur(d); });
    return () => { alive = false; };
  }, [url, dur]);
  const [ended, setEnded] = useState(false);
  const [full, setFull] = useState(false);
  // قايمة فيديوهات نفس صاحب المنشور (لو اتفتح من الملف الشخصي أو الخبر): سحب لفوق/تحت يتنقل بينهم
  const [pl, setPl] = useState<{ id: string; uri: string; label: string }[]>([]);
  const [curId, setCurId] = useState<string | null>(postId ?? null);
  useEffect(() => {
    if (!full || !postId || pl.length) return;
    let alive = true;
    void (async () => {
      try {
        const { data: me } = await supabase.from("posts").select("author_id").eq("id", postId).maybeSingle();
        const aid = (me as { author_id?: string | null } | null)?.author_id;
        if (!aid) return;
        const { data } = await supabase.from("posts").select("id, body, media_url").eq("author_id", aid).eq("media_type", "video").is("deleted_at", null).order("created_at", { ascending: false }).limit(40);
        const rows = ((data ?? []) as { id: string; body: string | null; media_url: string | null }[])
          .map((r) => ({ id: r.id, uri: publicMediaUrl(r.media_url) ?? "", label: r.body ?? "" })).filter((r) => r.uri);
        if (alive && rows.length > 1) setPl(rows);
      } catch { /* بنفضل على الفيديو الحالي بس */ }
    })();
    return () => { alive = false; };
  }, [full, postId, pl.length]);
  const curIdx = pl.findIndex((r) => r.id === curId);
  const cur = curIdx >= 0 ? pl[curIdx] : null;
  const step = (d: number) => { if (curIdx < 0 || pl.length < 2) return; setCurId(pl[(curIdx + d + pl.length) % pl.length].id); };
  const [barW, setBarW] = useState(1);
  const barRef = useRef<View>(null);
  const viewRef = useRef<VideoView>(null);
  const [captions, setCaptions] = useState(false);
  const viewed = useRef(false);
  const endedRef = useRef(false);
  const onEndRef = useRef(onEnd);
  useEffect(() => { onEndRef.current = onEnd; }, [onEnd]);
  const [wide, setWide] = useState(false);
  const [boxW, setBoxW] = useState(1);
  // اللمس على الفيديو نفسه: لمسة = تشغيل/إيقاف، دبل تيب = ±10 ثواني.
  // الـgesture handler بيميّز الاتنين بنفسه، فالضغطة الواحدة مش بتتحسب مرتين.
  const [seekFlash, setSeekFlash] = useState<number | null>(null);
  const flashRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  function seekBy(seconds: number) {
    try {
      const now = player.currentTime ?? 0;
      player.currentTime = Math.max(0, Math.min(dur || 1e9, now + seconds));
    } catch { /* خلص */ }
    setSeekFlash(seconds);
    if (flashRef.current) clearTimeout(flashRef.current);
    flashRef.current = setTimeout(() => setSeekFlash(null), 700);
  }
  function onDoubleTap(x: number) {
    seekBy(x < boxW / 3 ? -10 : 10);
  }
  const [clean, setClean] = useState(false);
  function onSingleTap() {
    setClean((prev) => {
      const next = !prev;
      onCleanChange?.(next);
      return next;
    });
  }
  const doubleTapGesture = Gesture.Tap()
    .numberOfTaps(2)
    .maxDelay(320)
    .maxDistance(40)
    .onEnd((e) => { runOnJS(onDoubleTap)(e.x); });
  const singleTapGesture = Gesture.Tap()
    .numberOfTaps(1)
    .maxDuration(260)
    .onEnd(() => { runOnJS(onSingleTap)(); });
  const tapGestures = Gesture.Exclusive(doubleTapGesture, singleTapGesture);

  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false }).catch(() => undefined);
    if (autoMuted) { try { player.muted = true; } catch { /* خلص */ } }
    else void SecureStore.getItemAsync(MUTE_KEY).then((v) => {
      if (v === "1") {
        setMuted(true);
        try { player.muted = true; } catch { /* خلص */ }
      }
    }).catch(() => undefined);
    if (autoPlay) try { player.play(); } catch { /* خلص */ }
  }, [player, autoPlay, autoMuted]);

  useEffect(() => {
    const t = setInterval(() => {
      try {
        setPlaying(player.playing);
        if (player.playing && postId && !viewed.current) {
          viewed.current = true;
          void supabase.rpc("record_post_view", { p_post: postId }).then(() => undefined, () => undefined);
        }
        setPos(player.currentTime ?? 0);
        const d = player.duration ?? 0;
        setDur((prev) => (d > 0 ? d : prev));
        const en = d > 0 && (player.currentTime ?? 0) >= d - 0.25 && !player.playing && !loop;
        if (en && !endedRef.current) onEndRef.current?.();
        endedRef.current = en;
        setEnded(en);
      } catch { /* المشغّل اتقفل */ }
    }, 250);
    return () => clearInterval(t);
  }, [player, loop]);

  function toggle() {
    if (silentAuto) {
      // ضغطة على الفيديو التلقائي = يفتح مشغّل اللقطات بالصوت (PDF القسم 24)
      setSilentAuto(false); setMuted(false);
      try { player.pause(); } catch { /* خلص */ }
      setFull(true);
      return;
    }
    try {
      if (ended) { player.currentTime = 0; player.play(); return; }
      if (player.playing) player.pause(); else player.play();
    } catch { /* خلص */ }
  }
  function toggleMute() {
    const next = !muted;
    setMuted(next);
    try { player.muted = next; } catch { /* خلص */ }
    void SecureStore.setItemAsync(MUTE_KEY, next ? "1" : "0").catch(() => undefined);
  }
  function cycleSpeed() {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    try { player.playbackRate = next; } catch { /* خلص */ }
  }
  // الترجمة تلقائيًا لو اختارها في إعدادات الكليبات والفيديو فيه مسار ترجمة مرفق
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      void getContentPref("clips", "captions", false).then((on) => {
        if (!live || on !== true) return;
        try {
          const tracks = player.availableSubtitleTracks ?? [];
          if (tracks.length) { player.subtitleTrack = tracks[0]; setCaptions(true); }
        } catch { /* خلص */ }
      });
    }, 1200);
    return () => { live = false; clearTimeout(t); };
  }, [player]);
  function toggleCaptions() {
    try {
      const tracks = player.availableSubtitleTracks ?? [];
      if (!tracks.length) { Alert.alert("مفيش ترجمة", "الفيديو ده مفيهوش ترجمة مرفقة."); return; }
      const next = !captions;
      player.subtitleTrack = next ? tracks[0] : null;
      setCaptions(next);
    } catch { /* خلص */ }
  }
  async function pip() {
    try {
      if (!isPictureInPictureSupported()) { Alert.alert("مش مدعوم", "نافذة الفيديو العائمة مش متاحة على جهازك."); return; }
      await viewRef.current?.startPictureInPicture();
    } catch { Alert.alert("مش مدعوم", "نافذة الفيديو العائمة مش متاحة دلوقتي."); }
  }
  function toggleLoop() {
    const next = !loop;
    setLoop(next);
    try { player.loop = next; } catch { /* خلص */ }
  }
  function seek(x: number) {
    if (!dur) return;
    try { player.currentTime = Math.max(0, Math.min(dur, (x / barW) * dur)); } catch { /* خلص */ }
  }
  const pct = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;

  return (
    <View ref={guardBox} collapsable={false} style={[styles.box, vRatio ? { aspectRatio: vRatio, maxHeight: 560 } : null, wide && { aspectRatio: 16 / 9 }]} onLayout={(e) => setBoxW(e.nativeEvent.layout.width || 1)}>
      <VideoView ref={viewRef} player={player} style={styles.video} contentFit="contain" nativeControls={false} allowsPictureInPicture onPictureInPictureStop={() => { try { setPlaying(player.playing); } catch { /* خلص */ } }} />
      <GestureDetector gesture={tapGestures}>
        <View style={StyleSheet.absoluteFill} accessible accessibilityRole="button" accessibilityLabel={playing ? "إيقاف الفيديو" : "تشغيل الفيديو"}>
          {!playing && (
            <View style={styles.center}>
              <Ionicons name={ended ? "refresh" : "play"} size={28} color="#fff" />
            </View>
          )}
          {seekFlash !== null && (
            <View style={styles.seekFlash} pointerEvents="none">
              <Text style={styles.seekFlashText}>{seekFlash > 0 ? `+${seekFlash} ث` : `${seekFlash} ث`}</Text>
            </View>
          )}
        </View>
      </GestureDetector>
      {!clean && <View style={styles.topRow}>
        <Pressable onPress={toggle} hitSlop={8} style={styles.round} accessibilityLabel={playing ? "إيقاف الفيديو" : "تشغيل الفيديو"}>
          <Ionicons name={playing ? "pause" : "play"} size={16} color="#fff" />
        </Pressable>
        {!!onMore && (
          <Pressable onPress={onMore} hitSlop={8} style={styles.round} accessibilityLabel="خيارات الفيديو">
            <Ionicons name="ellipsis-horizontal" size={17} color="#fff" />
          </Pressable>
        )}
        <Pressable onPress={() => setWide((w) => !w)} hitSlop={8} style={styles.round} accessibilityLabel={wide ? "عرض طولي 9:16" : "عرض عرضي 16:9"}>
          <Ionicons name={wide ? "phone-portrait-outline" : "tablet-landscape-outline"} size={16} color="#fff" />
        </Pressable>
        <Pressable onPress={toggleCaptions} hitSlop={8} style={[styles.round, captions && { backgroundColor: colors.gold }]} accessibilityLabel="الترجمة">
          <Ionicons name="text" size={16} color={captions ? colors.ink : "#fff"} />
        </Pressable>
        <Pressable onPress={() => void pip()} hitSlop={8} style={styles.round} accessibilityLabel="نافذة عائمة">
          <Ionicons name="albums-outline" size={16} color="#fff" />
        </Pressable>
        <Pressable onPress={toggleLoop} hitSlop={8} style={[styles.round, loop && { backgroundColor: colors.gold }]} accessibilityLabel="كرّر الفيديو">
          <Ionicons name="repeat" size={17} color={loop ? colors.ink : "#fff"} />
        </Pressable>
        <Pressable onPress={cycleSpeed} hitSlop={8} style={styles.round} accessibilityLabel="سرعة التشغيل">
          <Text style={styles.speed}>{speed}×</Text>
        </Pressable>
        <Pressable onPress={toggleMute} hitSlop={8} style={styles.round} accessibilityLabel={muted ? "شغّل الصوت" : "اكتم الصوت"}>
          <Ionicons name={muted ? "volume-mute" : "volume-high"} size={17} color="#fff" />
        </Pressable>
        <Pressable onPress={() => { try { player.pause(); } catch { /* خلص */ } setFull(true); }} hitSlop={8} style={styles.round} accessibilityLabel="ملء الشاشة">
          <Ionicons name="expand" size={16} color="#fff" />
        </Pressable>
      </View>}
      {!clean && <View style={styles.bottom}>
        <Text style={styles.time}>{fmt(dur > 0 ? Math.min(pos, dur) : pos)} / {fmt(dur)}</Text>
        <Pressable
          ref={barRef}
          onLayout={(e) => setBarW(e.nativeEvent.layout.width || 1)}
          onPress={(e) => seek(e.nativeEvent.locationX)}
          hitSlop={{ top: 12, bottom: 12 }}
          style={styles.bar}
          accessibilityLabel="شريط التقدّم"
        >
          <View style={[styles.fill, { width: `${pct}%` }]} />
        </Pressable>
      </View>}
      {full && <ClipPlayer uri={cur?.uri ?? url} visible postId={cur?.id ?? postId} authorId={authorId} label={cur ? cur.label : label} onClose={() => { setFull(false); setCurId(postId ?? null); }} nextUri={pl.length > 1 && curIdx >= 0 ? pl[(curIdx + 1) % pl.length].uri : undefined} prevUri={pl.length > 1 && curIdx >= 0 ? pl[(curIdx - 1 + pl.length) % pl.length].uri : undefined} onNext={pl.length > 1 ? () => step(1) : undefined} onPrev={pl.length > 1 ? () => step(-1) : undefined} />}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  box: { width: "100%", aspectRatio: 9 / 12, maxHeight: 460, borderRadius: 20, overflow: "hidden", backgroundColor: "#000" },
  video: { width: "100%", height: "100%" },
  center: { position: "absolute", alignSelf: "center", top: "42%", width: 58, height: 58, borderRadius: 29, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
  seekFlash: { position: "absolute", alignSelf: "center", top: "42%", backgroundColor: "rgba(0,0,0,0.6)", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  seekFlashText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  topRow: { position: "absolute", top: 10, left: 10, right: 10, flexDirection: "row-reverse", gap: 8, justifyContent: "flex-start" },
  round: { minWidth: 32, height: 32, paddingHorizontal: 6, borderRadius: 16, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
  speed: { color: "#fff", fontSize: 11, fontWeight: "700" },
  bottom: { position: "absolute", left: 10, right: 10, bottom: 8, gap: 6 },
  time: { color: "#fff", fontSize: 11, textShadowColor: "#000", textShadowRadius: 4 },
  bar: { height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.3)", overflow: "hidden" },
  fill: { height: 4, backgroundColor: colors.gold },
}));
