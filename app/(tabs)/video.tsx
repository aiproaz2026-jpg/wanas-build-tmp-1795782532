import { SoftBoundary } from "@/components/soft-boundary";
import { VIDEO_CATEGORIES, applyVideoCategory, type VideoCategory } from "@/lib/video-category";
import { GradientFill } from "@/components/gradient-box";
import { AppIcon } from "@/components/app-icon";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { RefreshControl } from "@/components/sound-refresh-control";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { WanasVideo } from "@/components/wanas-video";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { publicMediaUrl } from "@/lib/media";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { useLang } from "@/lib/i18n";
import { MusicChip } from "@/components/music-chip";
import { setEndedHandler } from "@/lib/autoplay-registry";
import { getMediaPrefs } from "@/lib/media-prefs";
import { Dimensions } from "react-native";
import { PostCard, type FeedPost } from "@/components/post-card";
import { ClipPlayer } from "@/components/clip-player";
import { VideoFeedCard } from "@/components/video-feed-card";

/**
 * تبويب الفيديو — بيجيب منشورات الفيديو الحقيقية من `posts` (media_type = video)
 * وبيعرضها في عمود رأسي بمشغّل حقيقي. القصص مكانها في الرئيسية تحت الأزرار.
 */
type PublicStory = {
  id: string;
  media_url: string;
  media_type: string | null;
  user_id: string;
  profiles?: { username: string | null; display_name: string | null; avatar_url: string | null } | null;
};
type VideoPost = {
  id: string;
  body: string;
  media_url: string | null;
  music?: { title: string; artist?: string; preview: string } | null;
  created_at: string;
  likes_count: number | null;
  profiles?: { username: string | null; display_name: string | null; avatar_url: string | null } | null;
};

function VideoCard({ post, onOpen }: { post: VideoPost; onOpen?: (url: string) => void }) {
  useThemeContext();
  const [url, setUrl] = useState<string | null>(post.media_url?.startsWith("http") ? post.media_url : null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // الرابط العام بيتحسب مرة واحدة بعد التركيب (بدون setState متزامن جوه الـ effect)
    const t = setTimeout(() => {
      const resolved = publicMediaUrl(post.media_url);
      if (resolved) setUrl(resolved);
      else setFailed(true);
    }, 0);
    return () => clearTimeout(t);
  }, [post.media_url]);

  return (
    <View style={styles.card}>
      <View style={styles.playerBox}>
        {url && !failed ? (
          <>
            <WanasVideo url={url} postId={post.id} onMore={() => onOpen?.(url)} />
            <Pressable onPress={() => onOpen?.(url)} hitSlop={8} style={styles.fullBtn} accessibilityLabel="فتح في مشغّل اللقطات">
              <Ionicons name="expand-outline" size={18} color="#fff" />
            </Pressable>
          </>
        ) : (
          <View style={styles.playerFallback}>
            {failed ? <Text style={styles.fallbackText}>الفيديو مش متاح دلوقتي</Text> : <ActivityIndicator color={colors.goldText} />}
          </View>
        )}
      </View>
      <View style={styles.meta}>
        <Text style={styles.author}>{post.profiles?.display_name ?? post.profiles?.username ?? "ونس"}</Text>
        <Text numberOfLines={3} style={styles.body}>{post.body}</Text>
        {!!post.music && <MusicChip music={post.music} compact />}
        <View style={styles.statsRow}>
          <Ionicons name="heart-outline" size={15} color={colors.muted} />
          <Text style={styles.stats}>{post.likes_count ?? 0}</Text>
        </View>
      </View>
    </View>
  );
}

export default function VideoScreen() {
  useThemeContext();
  const { t } = useLang();
  const router = useRouter();
  const [posts, setPosts] = useState<VideoPost[]>([]);
  const [cat, setCat] = useState<VideoCategory | "all">("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stories, setStories] = useState<PublicStory[]>([]);
  const listRef = React.useRef<FlatList>(null);
  const offRef = React.useRef(0);
  React.useEffect(() => {
    setEndedHandler(() => {
      if (getMediaPrefs().autoNext === false) return;
      listRef.current?.scrollToOffset({ offset: offRef.current + Dimensions.get("window").height * 0.7, animated: true });
    });
    return () => setEndedHandler(null);
  }, []);
  const [clip, setClip] = useState<{ uri: string; id: string; label: string; author?: { name: string; avatar?: string | null } } | null>(null);

  // بند 21: قصص تبويب الفيديو للعامة فقط (allow_in_video_tab = true ولسه ماخلصتش)
  const loadStories = useCallback(async () => {
    const { data } = await supabase
      .from("public_stories")
      .select("id, media_url, user_id, profiles!public_stories_user_id_fkey(username, display_name, avatar_url)")
      .is("deleted_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(20);
    setStories((data ?? []) as unknown as PublicStory[]);
  }, []);

  const load = useCallback(async () => {
    void loadStories();
    try {
      setError(null);
      const { data, error: err } = await applyVideoCategory(supabase
        .from("posts")
        .select("id, author_id, body, media_url, media_type, music, created_at, likes_count, comments_count, allow_comments, audience, profiles!posts_author_id_fkey(username, display_name, avatar_url, is_verified, verification_tone)")
        .eq("media_type", "video")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(30), cat);
      if (err) throw err;
      setPosts((data ?? []) as unknown as VideoPost[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تحميل الفيديوهات");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [loadStories, cat]);

  useEffect(() => {
    // تأجيل التحميل لما بعد أول رسم (بدون setState متزامن داخل الـeffect)
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const shown = posts;
  const hue = ["#8E55E8", "#3CC2AE", "#F0A060", "#D86A98"];
  const hue2 = ["#3A1D78", "#1A5A66", "#B65A55", "#5B3C9C"];
  const fmtN = (n: number | null | undefined) => { const v = n ?? 0; return v >= 1000 ? (v / 1000).toFixed(1) + "K" : String(v); };
  const open = (p: VideoPost) => {
    const u = publicMediaUrl(p.media_url);
    if (!u) return;
    setClip({ uri: u, id: p.id, label: p.body, author: { name: p.profiles?.display_name ?? p.profiles?.username ?? "ونس", avatar: publicMediaUrl(p.profiles?.avatar_url ?? null) } });
  };
    const tile = (p: VideoPost, i: number, big?: boolean) => (
    <Pressable key={p.id} onPress={() => open(p)} style={[big ? styles.feat : styles.gridTile, { backgroundColor: hue[i % hue.length] }]} accessibilityLabel={p.body || "فيديو"}>
      <GradientFill colors={[hue[i % hue.length], hue2[i % hue2.length]]} angle={160} />
      <View style={{ position: "absolute", top: -40, right: -30, width: 120, height: 120, borderRadius: 60, backgroundColor: "rgba(255,255,255,0.12)" }} />
      <View style={{ position: "absolute", top: 40, left: -40, width: 90, height: 90, borderRadius: 45, backgroundColor: "rgba(242,200,91,0.14)" }} />
      <View style={styles.tileShade} />
      {big ? (
        <>
          <View style={styles.featPlay}><Ionicons name="play" size={34} color="#fff" /></View>
          <View style={{ position: "absolute", right: 18, bottom: 16, left: 18 }}>
            <Text numberOfLines={1} style={styles.featTitle}>{p.body || "فيديو"}</Text>
            <Text style={styles.featMeta}>{p.profiles?.display_name ?? p.profiles?.username ?? "ونس"} · {fmtN(p.likes_count)} إعجاب</Text>
          </View>
        </>
      ) : (
        <>
          <View style={{ position: "absolute", top: "30%", alignSelf: "center", width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.38)", borderWidth: 1.5, borderColor: "rgba(255,255,255,0.7)", alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="play" size={18} color="#fff" />
          </View>
          <Text numberOfLines={2} style={{ position: "absolute", right: 8, left: 8, bottom: 26, color: "#fff", fontSize: 11.5, lineHeight: 16, textAlign: "right", fontFamily: "Cairo_700Bold" }}>{p.body || "فيديو"}</Text>
          <View style={styles.tileViews}><Text style={styles.tileViewsTx}>{fmtN(p.likes_count)}</Text><Ionicons name="heart" size={11} color="#fff" /></View>
        </>
      )}
    </Pressable>
  );

  return (
    <ScreenShell>
      <FlatList
        ref={listRef}
        data={shown}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingBottom: 90 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={colors.goldText} />}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={7}
        removeClippedSubviews
        ListHeaderComponent={(
          <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.storyRow}>
          <Pressable onPress={() => router.push("/public-story/new")} style={[styles.storyCard, { backgroundColor: "#2A1B4D", borderWidth: 1, borderColor: colors.border }]} accessibilityLabel="قصتك">
            <View style={styles.plusDot}><Ionicons name="add" size={26} color={colors.ink} /></View>
            <Text style={styles.storyCardName}>قصتك</Text>
          </Pressable>
          {stories.map((st, i) => {
            const uri = publicMediaUrl(st.media_url);
            const nm = st.profiles?.display_name ?? st.profiles?.username ?? "ونس";
            return (
              <Pressable key={st.id} onPress={() => router.push("/public-stories")} style={[styles.storyCard, { backgroundColor: hue[i % hue.length] }]}>
                <GradientFill colors={[hue[i % hue.length], hue2[i % hue2.length]]} angle={160} />
                {!!uri && <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
                <View style={styles.tileShade} />
                <View style={styles.storyAv}><Text style={styles.storyAvTx}>{nm.slice(0, 1)}</Text></View>
                <Text numberOfLines={1} style={styles.storyCardName}>{nm}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 14, paddingVertical: 8, flexDirection: "row-reverse" }}>
          {[{ key: "all" as const, label: "الكل" }, ...VIDEO_CATEGORIES].map((c) => (
            <Pressable key={c.key} onPress={() => setCat(c.key)} style={[styles.catChip, cat === c.key && styles.catChipOn]} accessibilityLabel={c.label}>
              <Text style={[styles.catText, cat === c.key && { color: colors.ink }]}>{c.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {loading && <ActivityIndicator color={colors.goldText} style={{ marginTop: 24 }} />}
        {!!error && <Text style={styles.error}>{error}</Text>}
        {!loading && !error && !shown.length && (
          <View style={styles.emptyBox}>
            <AppIcon name="clapper" size={44} />
            <Text style={styles.empty}>مفيش فيديوهات لسه، ارفع أول فيديو وخلّي الناس تتفرج.</Text>
          </View>
        )}
          </View>
        )}
        renderItem={({ item: p }) => (
          <View style={{ paddingHorizontal: 14, marginTop: 14 }}>
            <SoftBoundary name="VideoFeedCard"><VideoFeedCard post={p as never} onOpen={() => open(p)} /></SoftBoundary>
          </View>
        )}
      />
      <Pressable onPress={() => router.push("/post/new")} style={styles.fab} accessibilityLabel="ارفع فيديو">
        <Ionicons name="videocam" size={22} color={colors.ink} />
      </Pressable>
      {clip && <SoftBoundary name="ClipPlayer"><ClipPlayer uri={clip.uri} visible postId={clip.id} label={clip.label} author={clip.author} onClose={() => setClip(null)}
        onNext={() => { const i = posts.findIndex((x) => x.id === clip.id); const n = i >= 0 ? posts[i + 1] : undefined; if (n && n.media_url) open(n); else setClip(null); }} /></SoftBoundary>}
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    storyRow: { gap: 10, paddingHorizontal: 14, paddingTop: 10, flexDirection: "row-reverse" },
    storyCard: { width: 100, height: 140, borderRadius: 18, overflow: "hidden", justifyContent: "flex-end", padding: 10 },
    storyCardName: { color: "#fff", fontSize: 13, fontFamily: "Cairo_700Bold", textAlign: "right" },
    storyAv: { position: "absolute", top: 8, right: 8, width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: colors.gold, backgroundColor: "#1d1b26", alignItems: "center", justifyContent: "center" },
    storyAvTx: { color: "#fff", fontFamily: "Cairo_700Bold", fontSize: 14 },
    plusDot: { position: "absolute", top: 34, alignSelf: "center", width: 42, height: 42, borderRadius: 21, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    tileShade: { position: "absolute", left: 0, right: 0, bottom: 0, height: "55%", backgroundColor: "rgba(0,0,0,0.38)" },
    feat: { height: 230, borderRadius: 26, overflow: "hidden" },
    featPlay: { position: "absolute", top: "30%", alignSelf: "center", width: 62, height: 62, borderRadius: 31, backgroundColor: "rgba(255,255,255,0.22)", alignItems: "center", justifyContent: "center" },
    featTitle: { color: "#fff", fontSize: 16, fontFamily: "Cairo_700Bold", textAlign: "right" },
    featMeta: { color: "rgba(255,255,255,0.75)", fontSize: 11.5, textAlign: "right" },
    grid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, paddingHorizontal: 14, marginTop: 12 },
    gridTile: { width: "31.8%", aspectRatio: 0.77, borderRadius: 18, overflow: "hidden" },
    tileViews: { position: "absolute", top: 8, right: 8, flexDirection: "row-reverse", alignItems: "center", gap: 4 },
    tileViewsTx: { color: "#fff", fontSize: 11.5 },
    fab: { overflow: "hidden", position: "absolute", left: 16, bottom: 18, width: 52, height: 52, borderRadius: 26, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    header: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: colors.border },
    title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_900Black", fontWeight: "900", flex: 1, textAlign: "right" },
    catChip: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: 16, backgroundColor: colors.surface2 },
    catChipOn: { backgroundColor: colors.gold },
    catText: { color: colors.muted, fontSize: 13, fontFamily: "Cairo_700Bold" },
    storiesBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
    storiesText: { color: colors.goldText, fontSize: 12 },
    storyRail: { paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: colors.border },
    railTitle: { color: colors.text, fontSize: 12.5, fontWeight: "800", textAlign: "right", paddingHorizontal: 16, marginBottom: 8 },
    storyItem: { alignItems: "center", width: 68, gap: 5 },
    storyRing: { width: 62, height: 62, borderRadius: 31, padding: 2.5, borderWidth: 2, borderColor: colors.goldText },
    storyThumb: { width: "100%", height: "100%", borderRadius: 28, backgroundColor: colors.surface },
    storyName: { color: colors.muted, fontSize: 10.5, maxWidth: 64, textAlign: "center" },
    uploadBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 5, backgroundColor: colors.gold, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
    uploadText: { color: colors.ink, fontSize: 12, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    fullBtn: { position: "absolute", top: 6, left: 6, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
    card: { backgroundColor: colors.surface, borderRadius: 24, overflow: "hidden", borderWidth: 1, borderColor: colors.border },
    playerBox: { height: 240, backgroundColor: "#000" },
    player: { flex: 1 },
    playerFallback: { flex: 1, alignItems: "center", justifyContent: "center" },
    fallbackText: { color: colors.muted, fontSize: 12 },
    meta: { padding: 12, gap: 4 },
    author: { color: colors.text, fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    body: { color: colors.text, fontSize: 13, textAlign: "right", lineHeight: 20 },
    statsRow: { flexDirection: "row-reverse", alignItems: "center", gap: 5 },
    stats: { color: colors.muted, fontSize: 11 },
    error: { color: colors.red, textAlign: "center", padding: 12 },
    emptyBox: { alignItems: "center", gap: 10, marginTop: 40 },
    empty: { color: colors.muted, textAlign: "center", fontSize: 13, paddingHorizontal: 30 },
  }),
);
