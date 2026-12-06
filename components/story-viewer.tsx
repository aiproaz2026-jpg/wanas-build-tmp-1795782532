import { useMediaVersion } from "@/lib/media";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, Image, StyleSheet, Animated, Easing, PanResponder, Keyboard, BackHandler, useWindowDimensions, Pressable as RNPressable } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StoryEngage } from "@/components/story-engage";
import { StoryOverlayView, filterOverlay } from "@/components/story-overlay-view";
import { MusicChip } from "@/components/music-chip";
import { FilterLayers, filterByKey } from "@/components/media-filters";
import { PostMedia } from "@/components/post-media";
import { AppIcon } from "@/components/app-icon";
import { publicMediaUrl } from "@/lib/media";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { ActionSheet } from "@/components/action-sheet";
import { tr } from "@/lib/i18n-runtime";
import { showSnack } from "@/lib/dialog";
import { useKeyboardLift } from "@/lib/keyboard-lift";
import { RootOverlay } from "@/lib/root-overlay";

export type ViewerStory = {
  id: string;
  audience?: string | null;
  user_id: string;
  media_url: string;
  media_type: string;
  caption?: string | null;
  overlays?: unknown;
  music?: { title: string; artist?: string; preview: string; filter?: string | null } | null;
  created_at: string;
  profiles?: { username?: string | null; display_name: string | null; avatar_url: string | null } | null;
};

function VideoStory({ url, paused, onDur, ctl }: { url: string; paused: boolean; onDur: (s: number) => void; ctl?: React.MutableRefObject<{ seek: (d: number) => void } | null> }) {
  const p = useVideoPlayer(url, (pl) => { pl.loop = false; pl.play(); });
  // التحكّم من العرض النظيف: دبل تيب يمين/شمال = ±١٠ ثواني
  useEffect(() => {
    if (!ctl) return;
    ctl.current = { seek: (d: number) => { try { p.currentTime = Math.max(0, (p.currentTime ?? 0) + d); } catch { /* اتقفل */ } } };
    return () => { if (ctl) ctl.current = null; };
  }, [p, ctl]);
  useEffect(() => { try { if (paused) p.pause(); else p.play(); } catch { /* اتقفل */ } }, [paused, p]);
  useEffect(() => {
    let done = false;
    const t = setInterval(() => {
      try { const d = p.duration; if (!done && d && d > 0) { done = true; onDur(Math.min(d, 60)); clearInterval(t); } } catch { /* اتقفل */ }
    }, 250);
    const fb = setTimeout(() => { if (!done) { done = true; onDur(10); } }, 5000);
    return () => { clearInterval(t); clearTimeout(fb); };
  }, [p, onDur]);
  return <VideoView player={p} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} allowsPictureInPicture={false} />;
}

/** نصف شاشة بيعدّ اللمسات: لمسة = تشغيل/إيقاف، لمستين = ±١٠ ثواني (زي التيك توك). */
function TapHalf({ side, onSingle, onDouble }: { side: "left" | "right"; onSingle: () => void; onDouble: () => void }) {
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hit = () => {
    const now = Date.now();
    if (now - last.current < 280) {
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      last.current = 0;
      onDouble();
      return;
    }
    last.current = now;
    timer.current = setTimeout(() => { timer.current = null; last.current = 0; onSingle(); }, 280);
  };
  return (
    <RNPressable
      style={[StyleSheet.absoluteFill, side === "right" ? { left: "50%" } : { right: "50%" }]}
      onPress={hit}
      accessibilityRole="button"
      accessibilityLabel={side === "right" ? "لمسة مزدوجة تقدّم ١٠ ثواني" : "لمسة مزدوجة ترجّع ١٠ ثواني"}
    />
  );
}

function whenText(iso: string) {
  const d = new Date(iso); const h = d.getHours();
  return `\u200E${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, "0")}\u200E ${h < 12 ? "ص" : "م"}`;
}

/** عارض القصص الحقيقي: ملء الشاشة، شريط تقدّم، تشغيل تلقائي، لمسة للتخطّي، سحب لتحت للإغلاق. */
export function StoryViewer({ items: itemsIn, startIndex = 0, me, onClose, onSeen, onDeleted }: {
  items: ViewerStory[]; startIndex?: number; me: string | null; onClose: () => void; onSeen?: (s: ViewerStory) => void; onDeleted?: (id: string) => void;
}) {
  useMediaVersion();
  const [gone, setGone] = useState<string[]>([]);
  const items = React.useMemo(() => itemsIn.filter((x) => !gone.includes(x.id)), [itemsIn, gone]);
  const [delOpen, setDelOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [audOpen, setAudOpen] = useState(false);
  const [audBusy, setAudBusy] = useState(false);
  const [delBusy, setDelBusy] = useState(false);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [idx, setIdx] = useState(Math.min(Math.max(startIndex, 0), Math.max(items.length - 1, 0)));
  const [dur, setDur] = useState(0);
  const [hold, setHold] = useState(false);
  const [ended, setEnded] = useState(false);
  const [clean, setClean] = useState(false);
  const [manual, setManual] = useState(false);
  const [flash, setFlash] = useState<"play" | "pause" | null>(null);
  const seekRef = useRef<{ seek: (d: number) => void } | null>(null);
  const [kb, setKb] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const cur = useRef(0);
  const ty = useRef(new Animated.Value(0)).current;
  const story = items[idx];
  const paused = hold || kb || delOpen || delBusy || menuOpen || audOpen || audBusy || manual;

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 650);
    return () => clearTimeout(t);
  }, [flash]);

  const togglePlay = useCallback(() => {
    setManual((m) => { const next = !m; setFlash(next ? "pause" : "play"); return next; });
  }, []);

  useEffect(() => {
    const id = progress.addListener(({ value }) => { cur.current = value; });
    const a = Keyboard.addListener("keyboardDidShow", () => setKb(true));
    const b = Keyboard.addListener("keyboardDidHide", () => setKb(false));
    return () => { progress.removeListener(id); a.remove(); b.remove(); };
  }, [progress]);

  useEffect(() => {
    if (!story) return;
    progress.setValue(0); cur.current = 0;
    setEnded(false);
    setDur(story.media_type === "image" ? 5 : story.media_type === "audio" ? 20 : 0);
    onSeen?.(story);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, story?.id]);

  const go = useCallback((d: number) => {
    const n = idx + d;
    // مفيش انتقال تلقائي ولا خروج بالغلط: آخر ستوري بيوقف على حالة النهاية
    if (n >= items.length) { setEnded(true); return; }
    if (n < 0) { progress.setValue(0); cur.current = 0; return; }
    setIdx(n);
  }, [idx, items.length, onClose, progress]);

  // العرض النظيف: دبل تيب يمين/شمال = ±١٠ ثواني (فيديو) أو ستوري قبل/بعد (صورة)
  const seekBy = useCallback((dir: 1 | -1) => {
    if (story?.media_type === "video") { seekRef.current?.seek(dir === 1 ? 10 : -10); return; }
    go(dir);
  }, [story?.media_type, go]);

  useEffect(() => {
    if (!dur) return;
    if (paused) { progress.stopAnimation(); return; }
    const anim = Animated.timing(progress, { toValue: 1, duration: Math.max(50, (1 - cur.current) * dur * 1000), easing: Easing.linear, useNativeDriver: false });
    // خلص الوقت: بنقف ونعرض «إعادة التشغيل» — مفيش تنقّل لوحده
    anim.start(({ finished }) => { if (finished) setEnded(true); });
    return () => anim.stop();
  }, [dur, paused, idx, progress, go]);

  async function setAudience(next: string) {
    const st = items[idx];
    if (!st || audBusy) return;
    setAudBusy(true);
    try {
      const { error } = await supabase.from("stories").update({ audience: next }).eq("id", st.id);
      if (error) throw error;
      showSnack("اتغيّر مين يشوف الستوري");
      setAudOpen(false);
    } catch {
      showSnack("تعذّر التغيير، جرّب تاني");
    } finally {
      setAudBusy(false);
    }
  }

  async function deleteCurrent() {
    const st = items[idx];
    if (!st || delBusy) return;
    setDelBusy(true);
    try {
      const { data, error } = await supabase.rpc("delete_my_story", { p_id: st.id });
      if (error) throw error;
      const res = data as { media?: string; shared?: boolean } | null;
      if (res?.media && !res.shared && !res.media.startsWith("b2/")) {
        const bucket = res.media.startsWith("dm-media/") ? "dm-media" : res.media.startsWith("squad-media/") ? "squad-media" : "chat-media";
        const path = res.media.replace(/^(dm-media|squad-media|chat-media)\//, "");
        await supabase.storage.from(bucket).remove([path]).catch(() => undefined);
      }
      setDelOpen(false);
      onDeleted?.(st.id);
      if (items.length <= 1) { onClose(); return; }
      progress.setValue(0); cur.current = 0;
      setGone((g) => [...g, st.id]);
      if (idx >= items.length - 1) { onClose(); return; }
    } catch {
      setDelOpen(false);
    } finally { setDelBusy(false); }
  }

  // الكيبورد: نفس الحل المشترك — شريط الرد بيتزحزح مع الكيبورد جوه الستوري كمان
  const { lift: kbLift, onLayout: onRootLayout } = useKeyboardLift();

  const closeRef = useRef(onClose); closeRef.current = onClose;
  // زرار الرجوع: العارض بقى طبقة جوه التطبيق مش Modal، فبنقفل بزر الرجوع بنفسنا
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { closeRef.current(); return true; });
    return () => sub.remove();
  }, []);
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_e, g) => g.dy > 14 && g.dy > Math.abs(g.dx) * 1.3,
    onPanResponderMove: (_e, g) => { if (g.dy > 0) ty.setValue(g.dy); },
    onPanResponderRelease: (_e, g) => {
      if (g.dy > 110 || g.vy > 0.9) closeRef.current();
      else Animated.spring(ty, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
    },
    onPanResponderTerminate: () => { Animated.spring(ty, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start(); },
  })).current;

  if (!story) return null;
  const url = publicMediaUrl(story.media_url) ?? "";
  const name = story.profiles?.display_name ?? story.profiles?.username ?? "ونس";
  const avatar = publicMediaUrl(story.profiles?.avatar_url ?? null);

  return (
    <RootOverlay>
      <Animated.View style={[styles.root, { transform: [{ translateY: ty }] }]} onLayout={onRootLayout} {...pan.panHandlers}>
        <View style={StyleSheet.absoluteFill}>
          {story.media_type === "image" ? (
            <Image source={{ uri: url }} style={StyleSheet.absoluteFill} resizeMode="contain" />
          ) : story.media_type === "video" ? (
            <VideoStory key={story.id} url={url} paused={paused} onDur={setDur} ctl={seekRef} />
          ) : (
            <View style={styles.center}>
              <AppIcon name="mic" size={44} />
              <PostMedia path={story.media_url} type={story.media_type} />
            </View>
          )}
          {!!story.music?.filter && (filterByKey(story.music.filter) ? (
            <FilterLayers filter={story.music.filter} strength={(story.music as { strength?: number }).strength} uri={story.media_type === "image" ? url : null} />
          ) : (
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: filterOverlay(story.music.filter) }]} />
          ))}
          <StoryOverlayView overlays={story.overlays} />
          {story.audience === "close_friends" && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderWidth: 3, borderColor: "#C19A6B" }]} />}
        </View>

        {/* مناطق اللمس: يسار = التالي، يمين = السابق (RTL). الضغط المطوّل بيوقّف.
            في العرض النظيف: لمسة = تشغيل/إيقاف، لمستين يمين = +١٠ث، شمال = −١٠ث */}
        {!clean ? (
          <View style={[StyleSheet.absoluteFill, { flexDirection: "row" }]}>
            <RNPressable style={{ flex: 2 }} onPress={() => go(1)} onLongPress={() => setHold(true)} onPressOut={() => setHold(false)} delayLongPress={200} />
            <RNPressable style={{ flex: 1 }} onPress={() => go(-1)} onLongPress={() => setHold(true)} onPressOut={() => setHold(false)} delayLongPress={200} />
          </View>
        ) : (
          <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
            <TapHalf side="right" onSingle={togglePlay} onDouble={() => seekBy(1)} />
            <TapHalf side="left" onSingle={togglePlay} onDouble={() => seekBy(-1)} />
          </View>
        )}

        {!!flash && (
          <View pointerEvents="none" style={styles.flash}>
            <View style={styles.flashCircle}>
              <Ionicons name={flash === "play" ? "play" : "pause"} size={44} color="rgba(255,255,255,0.95)" />
            </View>
          </View>
        )}

        {ended && (
          <View style={styles.endWrap} pointerEvents="box-none">
            <View style={styles.endCard}>
              <Ionicons name="checkmark-circle-outline" size={34} color="#fff" />
              <Text style={styles.endTitle}>خلصت الستوري</Text>
              <Text style={styles.endSub}>{name} · {items.length} ستوري</Text>
              <RNPressable
                style={styles.endBtn}
                onPress={() => { setEnded(false); progress.setValue(0); cur.current = 0; setIdx(0); }}
                accessibilityRole="button"
                accessibilityLabel="إعادة تشغيل الستوري"
              >
                <Ionicons name="refresh" size={18} color="#1B1206" />
                <Text style={styles.endBtnText}>إعادة التشغيل</Text>
              </RNPressable>
              <RNPressable onPress={onClose} style={styles.endClose} accessibilityLabel="إغلاق"><Text style={styles.endCloseText}>إغلاق</Text></RNPressable>
            </View>
          </View>
        )}

        <View pointerEvents={clean ? "none" : "box-none"} style={[styles.top, { paddingTop: insets.top + 8 }, clean && { opacity: 0 }]}>
          <View style={styles.bars}>
            {items.map((s, i) => (
              <View key={s.id} style={styles.barBg}>
                <Animated.View style={[styles.barFill, { width: i < idx ? "100%" : i === idx ? progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) : "0%" }]} />
              </View>
            ))}
          </View>
          <View style={styles.head} pointerEvents="box-none">
            <RNPressable onPress={onClose} hitSlop={14} accessibilityLabel="إغلاق"><Ionicons name="close" size={28} color="#fff" /></RNPressable>
            <RNPressable
              onPress={() => { setClean((c) => { const next = !c; if (!next) setManual(false); return next; }); }}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={clean ? "إظهار التفاعلات" : "عرض نظيف"}
              testID="story-clean"
            >
              <Ionicons name={clean ? "contract-outline" : "expand-outline"} size={22} color="#fff" />
            </RNPressable>
            {!!me && story.user_id === me && (
              <RNPressable onPress={() => setMenuOpen(true)} hitSlop={12} accessibilityRole="button" accessibilityLabel="خيارات الستوري" testID="story-menu"><Ionicons name="ellipsis-vertical" size={24} color="#fff" /></RNPressable>
            )}
            <View style={{ flex: 1 }} />
            <View style={{ alignItems: "flex-end" }}>
              <Text style={styles.name}>{name}</Text>
              <Text style={styles.time}>{whenText(story.created_at)}</Text>
            </View>
            {!!avatar && <Image source={{ uri: avatar }} style={styles.av} />}
          </View>
        </View>

        {/* الشريط الغامق تحت إطار الستوري: التفاعلات والرد والتعليق والمشاركة والمشاهدين */}
        <View pointerEvents={clean ? "none" : "box-none"} style={[styles.bottom, { paddingBottom: insets.bottom + 10 + kbLift, maxHeight: height * 0.5, width }, clean && { opacity: 0 }]}>
          {!!story.caption && <Text style={styles.caption}>{story.caption}</Text>}
          <View style={styles.rail}>
            {!!story.music?.preview && <View style={{ alignItems: "flex-end", paddingHorizontal: 12 }}><MusicChip music={story.music} compact /></View>}
            <StoryEngage me={me} selfLift={false} story={{ kind: "home", id: story.id, ownerId: story.user_id, mediaUrl: story.media_url, mediaType: story.media_type, caption: story.caption ?? "" }} />
          </View>
        </View>

        {clean && (
          <RNPressable
            onPress={() => { setClean(false); setManual(false); }}
            style={[styles.cleanExit, { bottom: insets.bottom + 14 }]}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="خروج من العرض النظيف"
            testID="story-clean-exit"
          >
            <Ionicons name="contract-outline" size={18} color="rgba(255,255,255,0.9)" />
          </RNPressable>
        )}
      </Animated.View>
      <ActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="خيارات الستوري"
        sections={[{ key: "m", items: [
          { key: "aud", label: "مين يشوفها", icon: "people-outline", onPress: () => { setMenuOpen(false); setAudOpen(true); } },
          { key: "del", label: "حذف الستوري", icon: "trash-outline", danger: true, onPress: () => { setMenuOpen(false); setDelOpen(true); } },
          { key: "cancel", label: "إلغاء", icon: "close-outline", onPress: () => setMenuOpen(false) },
        ] }]}
      />
      <ActionSheet
        visible={audOpen}
        onClose={() => { if (!audBusy) setAudOpen(false); }}
        title="مين يشوف الستوري"
        subtitle={`الحالي: ${story?.audience === "public" ? "العامة" : story?.audience === "private" ? "أنا بس" : story?.audience === "followers" ? "المتابعين" : story?.audience === "friends_followers" ? "الأصدقاء والمتابعين" : "الأصدقاء"}`}
        sections={[{ key: "a", items: [
          { key: "friends", label: "الأصدقاء", icon: "people-outline", busy: audBusy, onPress: () => void setAudience("friends") },
          { key: "followers", label: "المتابعين", icon: "person-add-outline", busy: audBusy, onPress: () => void setAudience("followers") },
          { key: "friends_followers", label: "الأصدقاء والمتابعين", icon: "people-circle-outline", busy: audBusy, onPress: () => void setAudience("friends_followers") },
          { key: "public", label: "العامة", icon: "globe-outline", busy: audBusy, onPress: () => void setAudience("public") },
          { key: "private", label: "أنا بس", icon: "lock-closed-outline", busy: audBusy, onPress: () => void setAudience("private") },
          { key: "cancel", label: "إلغاء", icon: "close-outline", onPress: () => setAudOpen(false) },
        ] }]}
      />
      <ActionSheet
        visible={delOpen}
        onClose={() => { if (!delBusy) setDelOpen(false); }}
        title={tr("حذف القصة")}
        subtitle={tr("القصة دي هتتمسح ليك ولكل اللي شافوها ومش هترجع.")}
        sections={[{ key: "d", items: [
          { key: "del", label: tr("حذف القصة"), icon: "trash-outline", danger: true, busy: delBusy, onPress: () => void deleteCurrent() },
          { key: "cancel", label: tr("إلغاء"), icon: "close-outline", onPress: () => setDelOpen(false) },
        ] }]}
      />
    </RootOverlay>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 20 },
  endWrap: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.55)", zIndex: 20 },
  endCard: { alignItems: "center", gap: 8, backgroundColor: "rgba(20,16,10,0.92)", borderRadius: 22, paddingVertical: 22, paddingHorizontal: 26, borderWidth: 1, borderColor: "rgba(242,200,91,0.45)" },
  endTitle: { color: "#fff", fontSize: 17, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  endSub: { color: "rgba(255,255,255,0.72)", fontSize: 12 },
  endBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: "#F2C85B", borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10, marginTop: 6 },
  endBtnText: { color: "#1B1206", fontSize: 13.5, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  endClose: { paddingVertical: 6 },
  endCloseText: { color: "rgba(255,255,255,0.75)", fontSize: 12.5 },
  top: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: 10, gap: 10, backgroundColor: "transparent" },
  bars: { flexDirection: "row-reverse", gap: 4 },
  barBg: { flex: 1, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.35)", overflow: "hidden" },
  barFill: { height: 3, backgroundColor: "#fff", alignSelf: "flex-end" },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  av: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: colors.gold },
  name: { color: "#fff", fontSize: 14, fontFamily: "Cairo_700Bold" },
  time: { color: "rgba(255,255,255,0.75)", fontSize: 11 },
  bottom: { position: "absolute", bottom: 0, left: 0, gap: 8 },
  caption: { color: "#fff", fontSize: 15, textAlign: "center", paddingHorizontal: 16, textShadowColor: "rgba(0,0,0,0.6)", textShadowRadius: 4 },
  rail: { backgroundColor: "rgba(16,12,7,0.74)", borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 10, paddingBottom: 4, gap: 6 },
  flash: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  flashCircle: { width: 84, height: 84, borderRadius: 42, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
  cleanExit: { position: "absolute", left: 14, width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", opacity: 0.6 },
});
