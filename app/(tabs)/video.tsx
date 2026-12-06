import { useMediaVersion } from "@/lib/media";
import { SoftBoundary } from "@/components/soft-boundary";
import { VIDEO_CATEGORIES, applyVideoCategory, type VideoCategory } from "@/lib/video-category";
import { GradientFill } from "@/components/gradient-box";
import { AppIcon } from "@/components/app-icon";
import { DeviceEventEmitter } from "react-native";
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
import { useLiveTable } from "@/lib/use-live-table";
import { fetchRankedPosts, rankSeed } from "@/lib/ranking";
import { publicMediaUrl } from "@/lib/media";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { useLang } from "@/lib/i18n";
import { MusicChip } from "@/components/music-chip";
import { setEndedHandler } from "@/lib/autoplay-registry";
import { getMediaPrefs, loadMediaPrefs } from "@/lib/media-prefs";
import { readCache, writeCache } from "@/lib/swr-cache";
import { Dimensions } from "react-native";
import { PostCard, type FeedPost } from "@/components/post-card";
import { ClipPlayer } from "@/components/clip-player";
import { AddStoryFrame, VideoStoryFrame } from "@/components/video-story-frame";
import { VideoFeedCard } from "@/components/video-feed-card";
import { SearchField } from "@/components/search-field";

import { friendlyError } from "@/lib/error-text";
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
  views_count?: number | null;
  author_id?: string | null;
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
            <WanasVideo url={url} postId={post.id} authorId={post.author_id ?? undefined} onMore={() => onOpen?.(url)} />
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
          <Ionicons name="eye-outline" size={15} color={colors.muted} style={{ marginStart: 10 }} />
          <Text style={styles.stats}>{post.views_count ?? 0}</Text>
        </View>
      </View>
    </View>
  );
}

export default function VideoScreen() {
  useMediaVersion();
  useThemeContext();
  const { t } = useLang();
  const router = useRouter();
  const [posts, setPosts] = useState<VideoPost[]>([]);
  const [cat, setCat] = useState<VideoCategory | "all">("all");
  const [vq, setVq] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mineMap, setMineMap] = useState<Record<string, string>>({});
  const [savedSet, setSavedSet] = useState<Record<string, true>>({});
  const [stories, setStories] = useState<PublicStory[]>([]);
  // اعرض آخر نسخة محفوظة فورًا (يشتغل بالنت المقطوع) وبعدين حدّث في الخلفية
  React.useEffect(() => {
    let live = true;
    void readCache<{ rows: VideoPost[] }>("video").then((c) => {
      if (!live || !c?.rows?.length) return;
      setPosts((cur) => (cur.length ? cur : c.rows));
      setLoading(false);
    });
    return () => { live = false; };
  }, []);
  const listRef = React.useRef<FlatList>(null);
  const offRef = React.useRef(0);
  React.useEffect(() => {
    setEndedHandler(() => {
      if (getMediaPrefs().autoNext === false) return;
      listRef.current?.scrollToOffset({ offset: offRef.current + Dimensions.get("window").height * 0.7, animated: true });
    });
    return () => setEndedHandler(null);
  }, []);
  React.useEffect(() => {
    const sub = DeviceEventEmitter.addListener("wanas:tab-reselect", (n: string) => {
      if (n === "video") listRef.current?.scrollToOffset({ offset: 0, animated: true });
    });
    return () => sub.remove();
  }, []);
  const [clip, setClip] = useState<{ uri: string; id: string; label: string; views?: number; author?: { name: string; avatar?: string | null } } | null>(null);

  // بند 21: قصص تبويب الفيديو للعامة فقط (allow_in_video_tab = true ولسه ماخلصتش)
  const loadStories = useCallback(async () => {
    const { data, error: storyErr } = await supabase
      .from("public_stories")
      .select("id, media_url, user_id, profiles!public_stories_user_id_fkey(username, display_name, avatar_url)")
      .is("deleted_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(20);
    if (storyErr) { setError(friendlyError(storyErr)); return; }
    setStories((data ?? []) as unknown as PublicStory[]);
  }, []);

  // الستوريز والقصص: جديد يظهر لوحده
  useLiveTable("stories", () => { void loadStories(); });
  useLiveTable("public_stories", () => { void loadStories(); });

  const load = useCallback(async () => {
    void loadStories();
    try {
      setError(null);
      await loadMediaPrefs();
      const CLIP_SELECT = "id, author_id, body, media_url, media_type, music, created_at, likes_count, comments_count, views_count, allow_comments, audience, profiles!posts_author_id_fkey(username, display_name, avatar_url, is_verified, verification_tone)";
      // ترتيب شخصي للكليبات (rank_posts) لما ترتيب الموجز «مقترح»؛ لو مش متاح نرجع للأحدث
      const serverRanked = getMediaPrefs().feedOrder === "suggested"
        ? await fetchRankedPosts<VideoPost>(CLIP_SELECT, "clips", { limit: 30, category: cat && cat !== "all" ? cat : null, seed: rankSeed() })
        : null;
      const { data, error: err } = serverRanked ? { data: serverRanked, error: null } : await applyVideoCategory(supabase
        .from("posts")
        .select(CLIP_SELECT)
        .eq("media_type", "video")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(30), cat);
      if (err) throw err;
      let rows = (data ?? []) as unknown as VideoPost[];
      try {
        const u0 = (await supabase.auth.getUser()).data.user?.id;
        if (u0) {
          const { data: hid } = await supabase.from("post_prefs").select("post_id").eq("user_id", u0).in("kind", ["not_interested", "muted"]);
          const hide = new Set(((hid ?? []) as { post_id: string }[]).map((r) => r.post_id));
          if (hide.size) rows = rows.filter((r) => !hide.has(r.id));
        }
      } catch { /* اختياري */ }
      setPosts(rows);
      writeCache("video", { rows });
      // حالة تفاعلي وحفظي لكل الفيديوهات بطلبين بس (مش طلبين لكل كارت)
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (uid && rows.length) {
        const ids = rows.map((r) => r.id);
        const [rx, sv] = await Promise.all([
          supabase.from("post_reactions").select("post_id, reaction").eq("user_id", uid).in("post_id", ids),
          supabase.from("saves").select("post_id").eq("user_id", uid).in("post_id", ids),
        ]);
        const m: Record<string, string> = {};
        for (const r of (rx.data ?? []) as { post_id: string; reaction: string }[]) m[r.post_id] = r.reaction;
        const sset: Record<string, true> = {};
        for (const r of (sv.data ?? []) as { post_id: string }[]) sset[r.post_id] = true;
        setMineMap(m);
        setSavedSet(sset);
      }
    } catch (e) {
      setError(friendlyError(e, "تعذّر تحميل الفيديوهات"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [loadStories, cat]);

  // تحديث تلقائي: منشور جديد يظهر لوحده من غير سحب
  useLiveTable("posts", () => { void load(); });

  useEffect(() => {
    // تأجيل التحميل لما بعد أول رسم (بدون setState متزامن داخل الـeffect)
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const vqn = vq.trim().toLowerCase();
  const shown = vqn
    ? posts.filter((p) => [p.body ?? "", p.profiles?.display_name ?? "", p.profiles?.username ?? ""].some((v) => String(v).toLowerCase().includes(vqn)))
    : posts;
  const hue = ["#8E55E8", "#3CC2AE", "#F0A060", "#D86A98"];
  const hue2 = ["#3A1D78", "#1A5A66", "#B65A55", "#5B3C9C"];
  const open = useCallback((p: VideoPost) => {
    const u = publicMediaUrl(p.media_url);
    if (!u) return;
    setClip({ uri: u, id: p.id, label: p.body, views: p.views_count ?? 0, author: { name: p.profiles?.display_name ?? p.profiles?.username ?? "ونس", avatar: publicMediaUrl(p.profiles?.avatar_url ?? null) } });
  }, []);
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
          <AddStoryFrame label="قصتك" onPress={() => router.push("/public-story/new")} />
          {stories.map((st, i) => {
            const nm = st.profiles?.display_name ?? st.profiles?.username ?? "ونس";
            return <VideoStoryFrame key={st.id} name={nm} label={nm} uri={null} tint={hue[i % hue.length]} tint2={hue2[i % hue2.length]} onPress={() => router.push("/public-stories")} />;
          })}
        </ScrollView>
        <View style={{ paddingHorizontal: 14, paddingTop: 8 }}>
          <SearchField value={vq} onChangeText={setVq} placeholder="دوّر في المقاطع" />
        </View>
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
            <SoftBoundary name="VideoFeedCard"><VideoFeedCard post={p as never} onOpen={() => open(p)} mine={mineMap[p.id] ?? null} saved={!!savedSet[p.id]} /></SoftBoundary>
          </View>
        )}
      />
      <Pressable onPress={() => router.push("/post/new")} style={styles.fab} accessibilityLabel="ارفع فيديو">
        <Ionicons name="videocam" size={22} color={colors.ink} />
      </Pressable>
      {clip && <SoftBoundary name="ClipPlayer"><ClipPlayer uri={clip.uri} visible postId={clip.id} nextUri={(() => { const i = posts.findIndex((x) => x.id === clip.id); const n = i < 0 || !posts.length ? null : posts[(i + 1) % posts.length]; return n?.media_url ? publicMediaUrl(n.media_url) ?? undefined : undefined; })()} prevUri={(() => { const i = posts.findIndex((x) => x.id === clip.id); const n = i < 0 || !posts.length ? null : posts[(i - 1 + posts.length) % posts.length]; return n?.media_url ? publicMediaUrl(n.media_url) ?? undefined : undefined; })()} label={clip.label} author={clip.author} views={clip.views} onClose={() => setClip(null)}
        onNext={() => { const i = posts.findIndex((x) => x.id === clip.id); if (i < 0 || !posts.length) { setClip(null); return; } const n = posts[(i + 1) % posts.length]; if (n && n.media_url) open(n); else setClip(null); }}
        onPrev={() => { const i = posts.findIndex((x) => x.id === clip.id); if (i < 0 || !posts.length) return; const n = posts[(i - 1 + posts.length) % posts.length]; if (n && n.media_url) open(n); }} /></SoftBoundary>}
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
