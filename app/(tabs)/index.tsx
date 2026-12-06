import { useMediaVersion } from "@/lib/media";
import { StoryTrunk, groupStories } from "@/components/story-trunk";
import { ModNoticeBanner } from "@/components/mod-notice";
import { StoryViewer, type ViewerStory } from "@/components/story-viewer";
import { StoryBubble, OwnAvatar } from "@/components/story-bubble";
import { ringColorFor } from "@/lib/audience-colors";
import { useLiveNow } from "@/lib/live";
import { Avatar as LiveAvatar } from "@/components/wanas-ui";
import { loadMutedWords, hasMutedWord } from "@/lib/muted-words";
import { IText, AppIcon } from "@/components/app-icon";
import { getMediaPrefs, loadMediaPrefs } from "@/lib/media-prefs";
import { reportCrash } from "@/lib/crash-report";
import { countUnreadNotifications } from "@/lib/notif-count";
import { RamadanBanner } from "@/components/ramadan-banner";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, DeviceEventEmitter, FlatList, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "@/components/fast-image";
import { RefreshControl } from "@/components/sound-refresh-control";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BrandMark, Avatar } from "@/components/wanas-ui";
import { badgeColorFor } from "@/lib/theme-runtime";
import { publicMediaUrl } from "@/lib/media";
import { PostCard, type FeedPost } from "@/components/post-card";
import { colors } from "@/constants/wanas";
import { FeedSkeleton } from "@/components/skeleton";
import { supabase } from "@/lib/supabase";
import { useLiveTable } from "@/lib/use-live-table";
import { useUploadStatus } from "@/lib/upload-status";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { useLang } from "@/lib/i18n";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { readCache, writeCache } from "@/lib/swr-cache";
import { getContentPref } from "@/lib/content-prefs";
import { fetchRankedPosts, rankLocal, rankSeed } from "@/lib/ranking";

/**
 * الرئيسية — بار علوي (البحث · الأختام · الإشعارات · ☰) · القصص تحت الأزرار ·
 * ثلاث دوال سريعة (ونسة الصباح · كبسولة · الوضع الهادئ) · شريط «جاري تحميل منشورك»
 * بنسبة مئوية فعلية · وموجز حقيقي من `posts`.
 */
type Story = {
  id: string;
  user_id: string;
  media_url: string;
  media_type: string;
  created_at: string;
  profiles?: { username: string | null; display_name: string | null; avatar_url: string | null } | null;
};

export default function HomeScreen() {
  useMediaVersion();
  const { t } = useLang();
  useThemeContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const upload = useUploadStatus();
  const [fabOpen, setFabOpen] = useState(false);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const liveNow = useLiveNow();
  const [seenIds, setSeenIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [storyOpen, setStoryOpen] = useState<{ items: ViewerStory[]; index: number } | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const firstLoad = useRef(true);
  const fresh = useRef(false);
  const seenRef = useRef<string[]>([]);
  const subsRef = useRef<{ id: string; username: string | null; display_name: string | null; avatar_url: string | null }[]>([]);
  useEffect(() => {
    let live = true;
    void readCache<{ posts: FeedPost[]; stories: Story[]; seen: string[]; subs: { id: string; username: string | null; display_name: string | null; avatar_url: string | null }[] }>("home").then((c) => {
      if (!live || !c || fresh.current) return;
      setPosts(c.posts ?? []); setStories(c.stories ?? []); setSeenIds(new Set(c.seen ?? [])); setSubs(c.subs ?? []);
      setLoading(false);
    });
    return () => { live = false; };
  }, []);
  const [lastVisit, setLastVisit] = useState<number | null>(null);
  useEffect(() => {
    void (async () => {
      const prev = Number((await AsyncStorage.getItem("wanas:home-last-visit").catch(() => null)) ?? 0);
      const on = await getContentPref("posts", "catchUp", true);
      if (prev && on) setLastVisit(prev);
      await AsyncStorage.setItem("wanas:home-last-visit", String(Date.now())).catch(() => undefined);
    })();
  }, []);
  const listRef = useRef<FlatList<unknown>>(null);
  // «إخفاء المنشورات اللي شفتها»: بنسجّل اللي ظهر ثانية ونص على الأقل
  const seenPosts = useRef<Set<string>>(new Set());
  const seenLoaded = useRef(false);
  const viewCfg = useRef({ itemVisiblePercentThreshold: 60, minimumViewTime: 1500 }).current;
  const onViewable = useRef(({ viewableItems }: { viewableItems: { item: { id?: string } }[] }) => {
    let changed = false;
    for (const v of viewableItems) { const id = v.item?.id; if (id && !seenPosts.current.has(id)) { seenPosts.current.add(id); changed = true; } }
    if (changed) void AsyncStorage.setItem("wanas:seen-posts", JSON.stringify([...seenPosts.current].slice(-400))).catch(() => undefined);
  }).current;
  const [subs, setSubs] = useState<{ id: string; username: string | null; display_name: string | null; avatar_url: string | null }[]>([]);

  const load = useCallback(async () => {
    await loadMediaPrefs();
    try {
      setError(null);
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;
      setMe(uid);
      // الاشتراكات/المتابَعين — بيظهروا أفقيًا بعد أول منشور زي ستوريز إنستجرام (بند 14)
      if (uid) {
        const { data: follows } = await supabase
          .from("follows")
          .select("followed_id, profiles!follows_followed_id_fkey(id, username, display_name, avatar_url)")
          .eq("follower_id", uid)
          .limit(20);
        type SubRow = { id: string; username: string | null; display_name: string | null; avatar_url: string | null };
        const raw = (follows ?? []) as unknown as { profiles: SubRow | SubRow[] | null }[];
        const rows: SubRow[] = [];
        for (const f of raw) {
          const p = Array.isArray(f.profiles) ? f.profiles[0] : f.profiles;
          if (p?.id) rows.push(p);
        }
        setSubs(rows);
        subsRef.current = rows;
      }
      const FEED_SELECT = "id, author_id, body, media_type, media_url, media, music, created_at, likes_count, comments_count, views_count, allow_comments, archived_at, audience, profiles!posts_author_id_fkey(username, display_name, is_verified, verification_tone)";
      const suggestedOrder = getMediaPrefs().feedOrder === "suggested";
      // الترتيب الشخصي من السيرفر (rank_posts)؛ لو مش متاح نرجع للاستعلام القديم + ترتيب محلي
      const serverRanked = suggestedOrder ? await fetchRankedPosts<FeedPost>(FEED_SELECT, "feed", { limit: 30, seed: rankSeed() }) : null;
      const [feed, storyRows] = await Promise.all([
        serverRanked
          ? Promise.resolve({ data: serverRanked, error: null })
          : supabase
          .from("posts")
          .select(FEED_SELECT)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("created_at", { ascending: false })
          .limit(suggestedOrder ? 60 : 30),
        supabase
          .from("stories")
          .select("id, user_id, media_url, media_type, audience, caption, overlays, music, created_at, profiles!stories_user_id_fkey(username, display_name, avatar_url)")
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false })
          .limit(80),
      ]);
      if (feed.error) throw feed.error;
      let list = (feed.data ?? []) as unknown as FeedPost[];
      if (uid) {
        // «غير مهتم» و«كتم» من قائمة المنشور — لو الجدول لسه مش موجود نتجاهل بهدوء
        try {
          const { data: prefs } = await supabase.from("post_prefs").select("post_id").eq("user_id", uid).in("kind", ["not_interested", "muted"]);
          const hide = new Set((prefs ?? []).map((r: { post_id: string }) => r.post_id));
          if (hide.size) list = list.filter((p) => !hide.has(p.id));
        } catch { /* اختياري */ }
      }
      try {
        const muted = await loadMutedWords();
        if (muted.length) list = list.filter((p) => !hasMutedWord(p.body, muted));
      } catch { /* اختياري */ }
      if (suggestedOrder && !serverRanked) {
        const fl = subsRef.current.map((r) => r.id);
        list = rankLocal(list, { me: uid, follows: new Set(fl) }, 30);
      }
      // «منشورات مقترحة» مقفولة: الموجز من اللي بتتابعهم ومنشوراتك بس
      if (uid && (await getContentPref("posts", "suggested", true)) === false) {
        const { data: fl } = await supabase.from("follows").select("followed_id").eq("follower_id", uid).limit(2000);
        const allowed = new Set([uid, ...((fl ?? []) as { followed_id: string }[]).map((r) => r.followed_id)]);
        list = list.filter((p) => allowed.has(p.author_id));
      }
      // «إخفاء المنشورات اللي شفتها»
      if (await getContentPref("posts", "hideSeen", false)) {
        if (!seenLoaded.current) {
          try { for (const id of JSON.parse((await AsyncStorage.getItem("wanas:seen-posts")) ?? "[]") as string[]) seenPosts.current.add(id); } catch { /* فاضي */ }
          seenLoaded.current = true;
        }
        list = list.filter((p) => p.author_id === uid ? true : !seenPosts.current.has(p.id));
      }
      fresh.current = true;
      setPosts(list);
      setStories((storyRows.data ?? []) as unknown as Story[]);
      if (uid && storyRows.data?.length) {
        const { data: sv } = await supabase.from("story_views").select("story_id").eq("viewer_id", uid).in("story_id", (storyRows.data as { id: string }[]).map((r) => r.id));
        setSeenIds(new Set((sv ?? []).map((r: { story_id: string }) => r.story_id)));
        seenRef.current = (sv ?? []).map((r: { story_id: string }) => r.story_id);
      }
      writeCache("home", { posts: list, stories: (storyRows.data ?? []) as unknown as Story[], seen: [...seenRef.current], subs: subsRef.current });
      if (uid) {
        setUnread(await countUnreadNotifications(uid));
      }
    } catch (e) {
      const detail = e instanceof Error ? e.message : (e as { message?: string } | null)?.message;
      void reportCrash({ phase: "js-error", message: `feed-load-failed: ${detail ?? "unknown"}` });
      setError(detail ? `تعذّر تحميل الموجز (${detail})` : "تعذّر تحميل الموجز");
    } finally {
      setLoading(false);
      setRefreshing(false);
      firstLoad.current = false;
    }
  }, []);

  // تحديث تلقائي: منشور جديد يظهر لوحده من غير سحب
  useLiveTable("posts", () => { void load(); });

  useEffect(() => {
    // تأجيل التحميل لما بعد أول رسم (بدون setState متزامن داخل الـeffect)
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // أول ما ترجع من النشر، المنشور الجديد لازم يظهر أول حاجة
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener("wanas:tab-reselect", (n: string) => {
      if (n !== "index") return;
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
      setRefreshing(true);
      void load();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (!firstLoad.current) void load();
    }, [load]),
  );

  const storiesRow = (
    <View style={{ gap: 12 }}>
      {upload.state === "uploading" || upload.state === "saving" ? (
        <View style={styles.uploadBanner}>
          <View style={styles.uploadHead}>
            <Ionicons name="cloud-upload-outline" size={18} color={colors.goldText} />
            <Text style={styles.uploadText}>
              {upload.state === "uploading" ? `جاري تحميل منشورك… ${upload.percent}%` : "بنسجل منشورك…"}
            </Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${upload.state === "saving" ? 100 : upload.percent}%` }]} />
          </View>
        </View>
      ) : null}

      <RamadanBanner />
      <View style={styles.quickRow}>
        <Quick label="ونسة الصباح" art="morning" onPress={() => router.push("/morning")} />
        <Quick label="كبسولة" art="capsule" onPress={() => router.push("/capsule")} />
        <Quick label="الوضع الهادئ" art="moon" onPress={() => router.push("/quiet-mode")} />
        <Quick label="مساعد ونس" art="sparkle" onPress={() => router.push("/ai-chat" as never)} />
      </View>

      <Pressable style={styles.deenCard} onPress={() => router.push("/adhkar" as never)} accessibilityRole="button" accessibilityLabel="الأذكار والرقية">
        <View style={styles.deenIcon}><Ionicons name="book-outline" size={20} color={colors.goldText} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.deenTitle}>الأذكار والرقية</Text>
          <Text style={styles.deenSub}>أذكار الصباح والمساء · رقية شرعية · أدعية من القرآن والسنة · أحاديث اسم الله الأعظم</Text>
        </View>
        <Ionicons name="chevron-back" size={18} color={colors.muted} />
      </Pressable>

      <View style={styles.storiesBlock}>
        <View style={styles.storiesHead}>
          <Text style={styles.storiesTitle}>{t("home.stories")}</Text>
          <Pressable onPress={() => router.push("/(tabs)/stories")} hitSlop={8}>
            <Text style={styles.storiesMore}>{t("home.allStories")}</Text>
          </Pressable>
        </View>
        <FlatList
          horizontal
          inverted
          showsHorizontalScrollIndicator={false}
          data={groupStories(stories, seenIds, me)}
          keyExtractor={(g) => g.head.id}
          contentContainerStyle={styles.storiesRow}
          ListHeaderComponent={
            <View style={{ flexDirection: "row-reverse", gap: 12 }}>
            <Pressable style={styles.storyItem} onPress={() => router.push("/story/new")}>
              <StoryTrunk id="add" size={62} plus />
              <Text numberOfLines={1} style={styles.storyLabel}>{t("home.yourStory")}</Text>
            </Pressable>
          

              {liveNow.map((lv) => (
                <Pressable key={lv.id} style={styles.storyItem} onPress={() => router.push(`/live/${lv.id}` as never)} accessibilityLabel={lv.name}>
                  <View style={{ width: 66, height: 66, borderRadius: 33, borderWidth: 3, borderColor: "#d62d20", alignItems: "center", justifyContent: "center" }}>
                    <LiveAvatar initial={lv.name[0]} color={colors.surface3} size={56} userId={lv.host_id} />
                    <View style={{ position: "absolute", bottom: -6, backgroundColor: "#d62d20", borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 }}>
                      <Text style={{ color: "#fff", fontSize: 10, fontWeight: "bold" }}>{t("home.live")}</Text>
                    </View>
                  </View>
                  <Text numberOfLines={1} style={styles.storyLabel}>{lv.name}</Text>
                </Pressable>
              ))}
            
            </View>
          }
          renderItem={({ item: g }) => { const item = g.head; return (
            <Pressable style={styles.storyItem} onPress={() => { const first = g.items.find((x) => !seenIds.has(x.id)) ?? g.items[0]; setStoryOpen({ items: g.items as unknown as ViewerStory[], index: Math.max(0, g.items.findIndex((x) => x.id === first.id)) }); }}>
              <StoryBubble mediaUrl={item.media_url} mediaType={item.media_type} closeFriends={g.items.every((x) => (x as { audience?: string | null }).audience === "close_friends")} ringColor={ringColorFor(g.items.map((x) => (x as { audience?: string | null }).audience))} id={item.id} size={62} count={g.count} seenCount={g.seenCount} initial={(item.profiles?.display_name ?? item.profiles?.username ?? "و")[0]} />
              <Text numberOfLines={1} style={styles.storyLabel}>
                {item.user_id === me ? "قصتك" : item.profiles?.display_name ?? item.profiles?.username ?? "ونس"}
              </Text>
              {item.user_id === me && <OwnAvatar url={item.profiles?.avatar_url} />}
            </Pressable>
          ); }}
        />
      </View>
      {/* قالب النشر — الضغط عليه أو على أيقونة الصورة بيفتح المنشئ (بند 15) */}
      <Pressable style={styles.composerBar} onPress={() => router.push("/post/new")}>
        <View style={styles.composerAvatar}>
          {me ? <Avatar initial="أ" color={colors.surface3} size={36} userId={me} /> : <Ionicons name="person" size={16} color={colors.muted} />}
        </View>
        <Text style={styles.composerHint}>{t("home.composerHint")}</Text>
        <Pressable style={styles.composerIcon} onPress={() => router.push("/post/new?media=image")} hitSlop={6} accessibilityLabel="إضافة صورة">
          <AppIcon name="image" size={26} />
          <View style={styles.plusDot}><Ionicons name="add" size={11} color={colors.ink} /></View>
        </Pressable>
      </Pressable>
      <View style={styles.composerRow}>
        <Pressable style={styles.composerChip} onPress={() => router.push("/post/new?mode=live")}>
          <AppIcon name="live" size={20} />
          <Text style={styles.chipText}>{t("home.live")}</Text>
        </Pressable>
        <Pressable style={styles.composerChip} onPress={() => router.push("/post/new?focus=mention")}>
          <AppIcon name="at" size={20} />
          <Text style={styles.chipText}>{t("home.mentionFriends")}</Text>
        </Pressable>
        <Pressable style={styles.composerChip} onPress={() => router.push("/post/new?focus=feeling")}>
          <AppIcon name="happy" size={20} />
          <Text style={styles.chipText}>{t("home.feeling")}</Text>
        </Pressable>
      </View>
      <Text style={styles.feedTitle}>{t("home.feed")}</Text>
    </View>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {/* صف واحد من اليمين للشمال: لوجو WANAS · «هتونسنا النهارده؟» · مسافة · الختم · الإشعارات · البحث · ☰ أقصى الشمال */}
      <View style={styles.header}>
        <BrandMark compact />
        <Text style={styles.hello} numberOfLines={1}>{t("home.hello")}</Text>
        <Pressable onPress={() => router.push("/stamps")} hitSlop={6} style={styles.headerAction}>
          <Ionicons name="pricetags-outline" size={24} color={colors.gold} />
        </Pressable>
        <Pressable onPress={() => router.push("/notifications")} hitSlop={6} style={styles.headerAction}>
          <Ionicons name="notifications-outline" size={26} color={colors.text} />
          {unread > 0 && (
            <View style={[styles.badge, { backgroundColor: badgeColorFor(null) }]}>
              <Text style={styles.badgeText}>{unread > 9 ? "9+" : unread}</Text>
            </View>
          )}
        </Pressable>
        <Pressable onPress={() => router.push("/discover")} hitSlop={6} style={styles.headerAction}>
          <Ionicons name="search" size={26} color={colors.text} />
        </Pressable>
        <Pressable onPress={() => router.push("/guide")} hitSlop={6} style={styles.headerAction}>
          <Ionicons name="menu" size={26} color={colors.text} />
        </Pressable>
      </View>

      <ModNoticeBanner />
      {loading && posts.length === 0 && <FeedSkeleton />}
      {!!error && <Text style={styles.error}>{error}</Text>}

      <FlatList
        ref={listRef as never}
        data={posts}
        keyExtractor={(p) => p.id}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={7}
        removeClippedSubviews
        onViewableItemsChanged={onViewable as never}
        viewabilityConfig={viewCfg}
        ListHeaderComponent={storiesRow}
        contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 120 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
            tintColor={colors.goldText}
          />
        }
        ListEmptyComponent={!loading && !error ? <Text style={styles.empty}>مفيش منشورات لسه — ابدأ أول منشور واجمع الونس.</Text> : null}
        renderItem={({ item, index }) => (
          <>
            {lastVisit && new Date(item.created_at).getTime() < lastVisit && (index === 0 || new Date(posts[index - 1].created_at).getTime() >= lastVisit) && (
              <View style={styles.catchUp}><View style={styles.catchLine} /><Text style={styles.catchTx}>وصلت لحد هنا، دي منشورات شفتها قبل كده</Text><View style={styles.catchLine} /></View>
            )}
            <PostCard post={item} />
            {index === 0 && subs.length > 0 && (
              <View style={styles.subsBlock}>
                <Text style={styles.subsTitle}>{t("home.subs")}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.subsRow}>
                  {subs.map((u) => (
                    <Pressable key={u.id} style={styles.subItem} onPress={() => router.push(`/user/${u.id}`)}>
                      <View style={styles.subRing}>
                        {u.avatar_url ? (
                          <Image source={{ uri: publicMediaUrl(u.avatar_url) ?? undefined }} style={styles.subAvatar} />
                        ) : (
                          <View style={[styles.subAvatar, { alignItems: "center", justifyContent: "center" }]}>
                            <Ionicons name="person" size={20} color={colors.muted} />
                          </View>
                        )}
                      </View>
                      <Text numberOfLines={1} style={styles.subName}>{u.display_name ?? u.username ?? "ونس"}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            )}
          </>
        )}
      />

      {fabOpen && (
        <Pressable style={styles.fabBackdrop} onPress={() => setFabOpen(false)} accessibilityLabel="إغلاق القائمة">
          <View style={styles.fabMenu}>
            {([["منشور", "create-outline", "/post/new"], ["قصة", "aperture-outline", "/story/new"], ["فيديو", "videocam-outline", "/post/new"], ["غرفة صوتية", "mic-outline", "/(tabs)/councils"]] as const).map(([label, icon, href]) => (
              <Pressable key={label} style={styles.fabItem} onPress={() => { setFabOpen(false); router.push(href as never); }} accessibilityRole="button">
                <Ionicons name={icon} size={20} color={colors.goldText} />
                <Text style={styles.fabItemText}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      )}
      {!!storyOpen && (
        <StoryViewer
          items={storyOpen.items}
          startIndex={storyOpen.index}
          me={me}
          onClose={() => setStoryOpen(null)}
          onDeleted={() => void load()}
          onSeen={(st) => {
            setSeenIds((p) => new Set(p).add(st.id));
            if (me && st.user_id !== me) void supabase.from("story_views").insert({ story_id: st.id, viewer_id: me }).then(() => undefined, () => undefined);
          }}
        />
      )}
    </View>
  );
}

function Quick({ label, art, onPress }: { label: string; art: string; onPress: () => void }) {
  return (
    <Pressable style={styles.quick} onPress={onPress}>
      <AppIcon name={art} size={22} />
      <Text style={styles.quickLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    catchUp: { flexDirection: "row-reverse", alignItems: "center", gap: 10, marginVertical: 6 },
    catchLine: { flex: 1, height: 1, backgroundColor: colors.border },
    catchTx: { color: colors.muted, fontSize: 11.5 },
    screen: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: colors.border },
    headerAction: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
    hello: { color: colors.text, fontSize: 14.5, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right", flex: 1 },
    quickRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    deenCard: { flexDirection: "row-reverse", alignItems: "center", gap: 10, marginTop: 2, padding: 12, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.gold },
    deenIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: colors.goldSoft },
    deenTitle: { color: colors.text, fontSize: 14.5, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    deenSub: { color: colors.muted, fontSize: 11.5, textAlign: "right", marginTop: 2 },
    quick: { flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: colors.surface, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: colors.border, flexGrow: 1, flexBasis: "47%", justifyContent: "center" },
    quickLabel: { color: colors.text, fontSize: 11.5 },
    uploadBanner: { backgroundColor: colors.goldSoft, borderRadius: 14, padding: 12, gap: 8, borderWidth: 1, borderColor: colors.gold },
    uploadHead: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
    uploadText: { color: colors.goldText, fontSize: 12.5 },
    track: { height: 6, borderRadius: 3, backgroundColor: colors.surface3, overflow: "hidden" },
    fill: { height: "100%", backgroundColor: colors.gold, borderRadius: 3 },
    storiesBlock: { gap: 8 },
    storiesHead: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
    storiesTitle: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    storiesMore: { color: colors.muted, fontSize: 11.5 },
    storiesRow: { gap: 12, paddingVertical: 2 },
    storyItem: { alignItems: "center", gap: 6, width: 72 },
    addCircle: { width: 58, height: 66, borderTopLeftRadius: 30, borderBottomRightRadius: 30, borderTopRightRadius: 9, borderBottomLeftRadius: 9, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    storyRing: { width: 58, height: 66, borderTopLeftRadius: 30, borderBottomRightRadius: 30, borderTopRightRadius: 9, borderBottomLeftRadius: 9, borderWidth: 2, borderColor: colors.gold, alignItems: "center", justifyContent: "center" },
    storyRingMine: { borderColor: colors.muted },
    storyInner: { width: 50, height: 58, borderTopLeftRadius: 26, borderBottomRightRadius: 26, borderTopRightRadius: 6, borderBottomLeftRadius: 6, overflow: "hidden", backgroundColor: colors.surface3, alignItems: "center", justifyContent: "center" },
    thumb: { width: "100%", height: "100%" },
    storyLabel: { color: colors.text, fontSize: 10.5, textAlign: "center" },
    composerBar: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 10, marginTop: 12 },
  composerAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.background, alignItems: "center", justifyContent: "center" },
  composerHint: { flex: 1, color: colors.muted, fontSize: 13, textAlign: "right" },
  composerIcon: { padding: 4 },
  plusDot: { position: "absolute", bottom: -1, left: -3, width: 15, height: 15, borderRadius: 8, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  composerRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginTop: 8 },
  composerChip: { flexDirection: "row-reverse", alignItems: "center", gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6 },
  chipText: { color: colors.text, fontSize: 11.5 },
  subsBlock: { marginTop: 6, gap: 8 },
  subsTitle: { color: colors.text, fontSize: 13, fontWeight: "800", textAlign: "right" },
  subsRow: { gap: 12, flexDirection: "row-reverse", paddingVertical: 2 },
  subItem: { alignItems: "center", width: 64, gap: 4 },
  subRing: { width: 58, height: 58, borderRadius: 29, padding: 2, borderWidth: 2, borderColor: colors.goldText },
  subAvatar: { width: "100%", height: "100%", borderRadius: 25, backgroundColor: colors.surface },
  subName: { color: colors.muted, fontSize: 10.5, maxWidth: 62, textAlign: "center" },
  feedTitle: { color: colors.muted, fontSize: 12, textAlign: "right", marginTop: 4 },
    empty: { color: colors.muted, textAlign: "center", marginTop: 30 },
    error: { color: colors.red, textAlign: "center", padding: 10 },
    badge: { position: "absolute", top: -2, right: -4, borderRadius: 9, minWidth: 17, height: 17, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
    badgeText: { color: "#fff", fontSize: 9.5, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    fabBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.35)" },
    fabMenu: { position: "absolute", left: 20, bottom: 96, gap: 8 },
    fabItem: { flexDirection: "row-reverse", alignItems: "center", gap: 10, minHeight: 48, paddingHorizontal: 18, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    fabItemText: { color: colors.text, fontSize: 14, fontFamily: "Cairo_600SemiBold" },
    fab: { position: "absolute", left: 20, width: 58, height: 58, borderRadius: 29, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center", elevation: 6 },
  }),
);
