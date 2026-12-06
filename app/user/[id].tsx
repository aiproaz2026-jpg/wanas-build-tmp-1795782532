import { showSnack } from "@/lib/dialog";
import { withTimeout } from "@/lib/with-timeout";
import React, { useCallback, useEffect, useState } from "react";
import { SectionTitle } from "@/components/premium-ui";
import { IText } from "@/components/app-icon";
import { HighlightsStrip } from "@/components/highlights-strip";
import { StoryViewer, type ViewerStory } from "@/components/story-viewer";
import { PhotoViewer, PhotoMenu, type PhotoKind } from "@/components/profile-photo-actions";
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Alert, Switch } from "react-native";
import { Image } from "@/components/fast-image";
import { RefreshControl } from "@/components/sound-refresh-control";
import { Pressable } from "@/components/sound-pressable";
import { useLang } from "@/lib/i18n";
import { useLiveNow } from "@/lib/live";
import { Ionicons } from "@expo/vector-icons";
import { useAudioPlayer } from "expo-audio";
import { publicMediaUrl } from "@/lib/media";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenShell, Avatar, VerificationBadge } from "@/components/wanas-ui";
import { PostCard, type FeedPost } from "@/components/post-card";
import { colors } from "@/constants/wanas";
import { tr } from "@/lib/i18n-runtime";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

import { friendlyError } from "@/lib/error-text";
type Profile = {
  id: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  cover_url: string | null;
  is_verified: boolean | null;
  verification_tone?: string | null;
  city: string | null;
  work: string | null;
  link_url: string | null;
  status_text: string | null;
  status_expires_at?: string | null;
  voice_path?: string | null;
  field_privacy?: Record<string, "all" | "followers" | "me"> | null;
  created_at: string;
};

/**
 * ملف المستخدم — القسم 16.
 * بروفايل حقيقي من `profiles`، متابعة/إلغاء متابعة من `follows`،
 * بدء محادثة، حظر وكتم حقيقيان، ومنشوراته العامة.
 */
export default function UserProfileScreen() {
  useThemeContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t } = useLang();
  const liveHere = useLiveNow().find((l) => l.host_id === String(id)) ?? null;
  const [me, setMe] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  // قصص صاحب الملف: الدوسة على صورته أو غلافه بتفتحها (زي فيسبوك، بتصميم ونس)
  const [stories, setStories] = useState<ViewerStory[]>([]);
  const [storyOpen, setStoryOpen] = useState(false);
  // الضغط المطوّل على الصورة/الغلاف عند أي حد: فتح الصورة أو القصة
  const [photoMenu, setPhotoMenu] = useState<PhotoKind | null>(null);
  const [photoOpen, setPhotoOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    void supabase
      .from("stories")
      .select("id, user_id, media_url, media_type, audience, caption, overlays, music, created_at, expires_at")
      .eq("user_id", id)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: true })
      .then(({ data }) => { if (alive) setStories(((data ?? []) as unknown) as ViewerStory[]); }, () => undefined);
    return () => { alive = false; };
  }, [id]);
  const hasStory = stories.length > 0;

  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [following, setFollowing] = useState(false);
  const [requested, setRequested] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const voiceUrl = publicMediaUrl(profile?.voice_path ?? null);
  const voicePlayer = useAudioPlayer(voiceUrl ? { uri: voiceUrl } : null);
  function canSee(k: string): boolean {
    const v = profile?.field_privacy?.[k] ?? "all";
    if (v === "all" || (!!me && me === id)) return true;
    return v === "followers" && following;
  }
  const [blocked, setBlocked] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [muted, setMuted] = useState(false);
  const [followers, setFollowers] = useState<number | null>(0);
  const [followingCount, setFollowingCount] = useState<number | null>(0);
  const [hiddenFromHim, setHiddenFromHim] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!id) return;
    void supabase.rpc("profile_is_hidden", { p_owner: id }).then(({ data }) => setHidden(data === true));
  }, [id, following]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      if (!id) return;
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;
      setMe(uid);

      const baseCols = "id, username, display_name, bio, avatar_url, cover_url, is_verified, verification_tone, city, work, link_url, status_text, status_expires_at, created_at";
      let { data: p, error: pe } = await supabase.from("profiles").select(baseCols + ", voice_path, field_privacy").eq("id", id).maybeSingle();
      if (pe) ({ data: p, error: pe } = await supabase.from("profiles").select(baseCols).eq("id", id).maybeSingle());
      if (pe) throw pe;
      if (!p) {
        setError("الملف ده مش موجود");
        return;
      }
      const { data: priv } = await supabase.rpc("get_profile_private", { p_uid: id });
      const pr = (Array.isArray(priv) ? priv[0] : priv) as { city?: string | null; work?: string | null; link_url?: string | null } | null;
      setProfile({ ...(p as unknown as Profile), city: pr?.city ?? null, work: pr?.work ?? null, link_url: pr?.link_url ?? null });

      const { data: userPosts } = await supabase
        .from("posts")
        .select("id, author_id, body, media_type, media_url, media, music, created_at, likes_count, comments_count, views_count, allow_comments, archived_at, audience, profiles!posts_author_id_fkey(username, display_name, is_verified, verification_tone)")
        .eq("author_id", id)
        .is("deleted_at", null)
        .or("music->>hidden_profile.is.null,music->>hidden_profile.neq.true")
        .order("created_at", { ascending: false })
        .limit(20);
      setPosts((userPosts ?? []) as unknown as FeedPost[]);

      const { data: lc } = await supabase.rpc("profile_list_counts", { p_user: id });
      const row = (Array.isArray(lc) ? lc[0] : lc) as { followers: number | null; following: number | null } | null;
      setFollowers(row?.followers == null ? null : Number(row.followers));
      setFollowingCount(row?.following == null ? null : Number(row.following));

      if (uid && uid !== id) {
        const [fl, bl, mu, hf, fq] = await Promise.all([
          supabase.from("follows").select("follower_id").eq("follower_id", uid).eq("followed_id", id).maybeSingle(),
          supabase.from("blocks").select("blocker_id").eq("blocker_id", uid).eq("blocked_id", id).maybeSingle(),
          supabase.from("muted_users").select("muter_id").eq("muter_id", uid).eq("muted_user_id", id).maybeSingle(),
          supabase.from("hidden_from_viewers").select("viewer_id").eq("owner_id", uid).eq("viewer_id", id).maybeSingle(),
          supabase.from("follow_requests").select("requester_id").eq("requester_id", uid).eq("target_id", id).maybeSingle(),
        ]);
        setRequested(!!fq.data && !fl.data);
        setHiddenFromHim(!!hf.data);
        setFollowing(!!fl.data);
        setBlocked(!!bl.data);
        setMuted(!!mu.data);
      }
    } catch (e) {
      setError(friendlyError(e, "تعذّر تحميل الملف"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  // تسجيل زيارة الركن (مرة لكل فتح شاشة) — الفشل صامت لو جدول profile_visits لسه مش متعمل
  useEffect(() => {
    if (!me || !id || me === id) return;
    void supabase.from("profile_visits").insert({ profile_id: id, visitor_id: me }).then(() => undefined, () => undefined);
  }, [me, id]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (active) await load();
    })();
    return () => {
      active = false;
    };
  }, [load]);

  async function toggleFollow() {
    if (followBusy) return;
    if (!id) { showSnack("مش عارفين مين الحساب، جرّب تفتح الصفحة تاني"); return; }
    if (!me) { showSnack("مش مسجّل دخول، سجّل دخول وجرّب تاني"); return; }
    setFollowBusy(true);
    try {
      if (requested && !following) {
        // طلب متابعة معلّق: الضغطة التانية بتلغيه
        setRequested(false);
        const { error: cErr } = await withTimeout(supabase.rpc("cancel_follow_request", { p_target: id }));
        if (cErr) { setRequested(true); showSnack("مش تم إلغاء الطلب: " + cErr.message); }
        return;
      }
      const was = following;
      if (was) {
        setFollowing(false);
        setFollowers((c) => (c == null ? c : Math.max(0, c - 1)));
        const { error: dErr } = await withTimeout(supabase.from("follows").delete().eq("follower_id", me).eq("followed_id", id));
        if (dErr) { setFollowing(true); setFollowers((c) => (c == null ? c : c + 1)); showSnack("مش تم إلغاء المتابعة: " + dErr.message); }
        return;
      }
      // متابعة: لو الحساب مقفول السيرفر بيعمل طلب متابعة معلّق بدل متابعة فعلية
      const { data: res, error: err } = await withTimeout(supabase.rpc("follow_user", { p_target: id }));
      if (!err) {
        if (res === "requested") { setRequested(true); showSnack("اتبعت طلب متابعة، مستني الموافقة"); }
        else { setFollowing(true); setFollowers((c) => (c == null ? c : c + 1)); void load(); showSnack("بقيت بتتابعه"); }
        return;
      }
      // احتياطي: إدراج مباشر لو الدالة مش متاحة على السيرفر
      const { error: insErr } = await supabase.from("follows").insert({ follower_id: me, followed_id: id });
      if (!insErr) { setFollowing(true); setFollowers((c) => (c == null ? c : c + 1)); void load(); showSnack("بقيت بتتابعه"); return; }
      showSnack("مش تم المتابعة: " + (insErr.message || err.message));
    } catch (e) {
      showSnack(friendlyError(e, "مش تم، جرّب تاني"));
    } finally {
      setFollowBusy(false);
    }
  }

  async function toggleMute() {
    if (!me || !id) return;
    if (muted) {
      const { error: err } = await supabase.from("muted_users").delete().eq("muter_id", me).eq("muted_user_id", id);
      if (err) return Alert.alert("مش تم", err.message);
      setMuted(false);
    } else {
      const { error: err } = await supabase.from("muted_users").insert({ muter_id: me, muted_user_id: id });
      if (err) return Alert.alert("مش تم", err.message);
      setMuted(true);
    }
  }

  function toggleBlock() {
    if (!me || !id) return;
    if (blocked) {
      Alert.alert("إلغاء الحظر", "هيرجع يشوف محتواك ويتفاعل معاك.", [
        { text: "إلغاء", style: "cancel" },
        {
          text: "الغِ",
          onPress: async () => {
            const { error: err } = await supabase.from("blocks").delete().eq("blocker_id", me).eq("blocked_id", id);
            if (err) return Alert.alert("مش تم", err.message);
            setBlocked(false);
            await load();
          },
        },
      ]);
      return;
    }
    Alert.alert("حظر", "مش هيشوف منشوراتك ولا هتقدر تراسله. الحظر بيشتغل في الاتجاهين.", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "احظر",
        style: "destructive",
        onPress: async () => {
          const { error: err } = await supabase.from("blocks").insert({ blocker_id: me, blocked_id: id });
          if (err) return Alert.alert("مش تم", err.message);
          if (following) await supabase.from("follows").delete().eq("follower_id", me).eq("followed_id", id);
          setBlocked(true);
          setFollowing(false);
          setPosts([]);
        },
      },
    ]);
  }

  function message() {
    if (!id || !profile) return;
    router.push({
      pathname: "/chat/[id]",
      params: { id, name: profile.display_name ?? profile.username },
    });
  }

  async function toggleHideFromHim(v: boolean) {
    if (!id) return;
    setHiddenFromHim(v);
    const { error: err } = await supabase.rpc("set_hidden_from", { p_viewer: id, p_hidden: v });
    if (err) { setHiddenFromHim(!v); showSnack("ما قدرناش نحفظ، جرّب تاني"); return; }
    showSnack(v ? "اتخفت منشوراتك واستوريهاتك عنه" : "رجّعنا ظهور منشوراتك واستوريهاتك له");
  }

  if (loading) {
    return (
      <ScreenShell>
        <View style={styles.center}>
          <ActivityIndicator color={colors.goldText} />
        </View>
      </ScreenShell>
    );
  }

  return (
    <ScreenShell>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 50 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor={colors.goldText}
          />
        }
      >
        <Pressable
          style={styles.cover}
          onPress={() => { if (hasStory) setStoryOpen(true); else { const u = publicMediaUrl(profile?.cover_url ?? null); if (u) setPhotoOpen(u); } }}
          onLongPress={() => setPhotoMenu("cover")}
          delayLongPress={350}
          accessibilityRole="button"
          accessibilityLabel={hasStory ? "افتح القصة" : "صورة الغلاف"}
        >
          {!!profile?.cover_url && <Image source={{ uri: publicMediaUrl(profile.cover_url) ?? undefined }} style={styles.coverImg} resizeMode="cover" />}
          {hasStory && <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, borderWidth: 3, borderColor: colors.gold }} />}
          <Pressable style={styles.back} onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)"))} hitSlop={10}>
            <Ionicons name="arrow-forward" size={22} color="#fff" />
          </Pressable>
        </Pressable>

        <View style={styles.head}>
          <Pressable
            style={[styles.avatarWrap, liveHere ? { borderWidth: 3, borderColor: "#d62d20", borderRadius: 50, padding: 2 } : null, hasStory && !liveHere ? { borderColor: colors.gold, borderWidth: 3.5 } : null]}
            onPress={() => { if (liveHere) router.push(`/live/${liveHere.id}` as never); else if (hasStory) setStoryOpen(true); }}
            onLongPress={() => setPhotoMenu("avatar")}
            delayLongPress={350}
            accessibilityRole="button"
            accessibilityLabel={hasStory ? "افتح القصة" : "الصورة الشخصية"}
          >
            <Avatar initial={(profile?.display_name ?? profile?.username ?? "و")[0]} color={colors.surface3} size={84} userId={id} />
            {!!liveHere && (
              <View style={{ position: "absolute", bottom: -8, alignSelf: "center", backgroundColor: "#d62d20", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 }}>
                <Text style={{ color: "#fff", fontSize: 11, fontWeight: "bold" }}>{t("home.live")}</Text>
              </View>
            )}
          </Pressable>
          <View style={styles.nameRow}>
            <Text style={styles.name}>{profile?.display_name ?? profile?.username ?? "—"}</Text>
            {profile?.is_verified && <VerificationBadge tone={(profile.verification_tone as "yellow") ?? "yellow"} small />}
          </View>
          <Text style={styles.handle}>@{profile?.username ?? "—"}</Text>
          {!hidden && !!profile?.status_text && (!profile.status_expires_at || new Date(profile.status_expires_at) > new Date()) && <Text style={styles.status}>{profile.status_text}</Text>}
          {!hidden && !!profile?.bio && <Text style={styles.bio}>{profile.bio}</Text>}
          {!hidden && !!voiceUrl && (
            <Pressable onPress={() => { voicePlayer.seekTo(0); voicePlayer.play(); }} style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 }}>
              <Ionicons name="play-circle" size={28} color={colors.goldText} />
              <Text style={styles.meta}>اسمع بصمة صوتي</Text>
            </Pressable>
          )}

          {hidden && (
            <View style={{ alignItems: "center", gap: 6, paddingVertical: 14 }}>
              <Ionicons name="lock-closed-outline" size={26} color={colors.goldText} />
              <Text style={styles.name}>الحساب مقفول</Text>
              <Text style={styles.meta}>تابعه أو ابعتله طلب صداقة عشان تشوف المنشورات والتفاصيل.</Text>
            </View>
          )}
          {!hidden && <View style={styles.metaRow}>
            {!!profile?.city && true && <IText style={styles.meta}>📍 {profile.city}</IText>}
            {!!profile?.work && true && <IText style={styles.meta}>💼 {profile.work}</IText>}
            {!!profile?.link_url && true && <IText style={styles.meta} numberOfLines={1}>🔗 {profile.link_url}</IText>}
            <Text style={styles.meta}>عضو من {profile?.created_at ? new Date(profile.created_at).toLocaleDateString("ar-EG-u-nu-latn") : "—"}</Text>
          </View>}

          {!hidden && <View style={styles.counts}>
            <Text style={styles.count}><Text style={styles.countNum}>{followingCount ?? "مخفي"}</Text> يتابع</Text>
            <Text style={styles.count}><Text style={styles.countNum}>{followers ?? "مخفي"}</Text> متابع</Text>
            <Text style={styles.count}><Text style={styles.countNum}>{posts.length}</Text> منشور</Text>
          </View>}

          {!!id && <HighlightsStrip ownerId={id} />}

          {me !== id && (
            <View style={styles.actions}>
              <Pressable style={[styles.primary, (following || requested) && styles.secondary]} onPress={toggleFollow} accessibilityRole="button">
                <Text style={[styles.primaryText, (following || requested) && { color: colors.text }]}>
                  {following ? "بتتابعه" : requested ? tr("تم إرسال الطلب") : "متابعة"}
                </Text>
              </Pressable>
              <Pressable style={styles.iconBtn} onPress={message} accessibilityLabel="ابعت رسالة">
                <Ionicons name="chatbubble-outline" size={20} color={colors.text} />
              </Pressable>
              <Pressable style={styles.iconBtn} onPress={toggleMute} accessibilityLabel={muted ? "إلغاء الكتم" : "اكتم"}>
                <Ionicons name={muted ? "volume-mute" : "volume-high-outline"} size={20} color={muted ? colors.goldText : colors.text} />
              </Pressable>
              <Pressable style={styles.iconBtn} onPress={toggleBlock} accessibilityLabel={blocked ? "إلغاء الحظر" : "احظر"}>
                <Ionicons name={blocked ? "lock-open-outline" : "ban-outline"} size={20} color={blocked ? colors.red : colors.text} />
              </Pressable>
            </View>
          )}

          {me !== id && !hidden && (
            <View style={styles.hideRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.hideTitle}>إخفاء منشوراتي واستوريهاتي عنه</Text>
                <Text style={styles.hideMeta}>هيفضل في المتابعين والأصدقاء، بس مش هيشوف منشوراتك ولا استوريهاتك. تقدر ترجّعها في أي وقت.</Text>
              </View>
              <Switch value={hiddenFromHim} onValueChange={(v) => void toggleHideFromHim(v)} trackColor={{ true: colors.gold, false: colors.surface3 }} thumbColor={colors.text} accessibilityLabel="إخفاء منشوراتي واستوريهاتي عنه" />
            </View>
          )}

          {!!error && <Text style={styles.error}>{error}</Text>}
          {blocked && <Text style={styles.blockNote}>انت حاظر الحساب ده — مش بيظهر لك محتواه.</Text>}
        </View>

        {!hidden && <View style={{ padding: 16, gap: 12 }}>
          <SectionTitle icon="pencil" title="منشوراته" />
          {posts.length === 0 && <Text style={styles.empty}>مفيش منشورات ظاهرة.</Text>}
          {posts.map((p) => (
            <PostCard key={p.id} post={p} />
          ))}
        </View>}
      </ScrollView>
      <PhotoMenu
        kind={photoMenu ?? "avatar"}
        open={photoMenu !== null}
        hasPhoto={!!(photoMenu === "cover" ? publicMediaUrl(profile?.cover_url ?? null) : publicMediaUrl(profile?.avatar_url ?? null))}
        hasStory={hasStory}
        canEdit={false}
        onClose={() => setPhotoMenu(null)}
        onChange={() => undefined}
        onOpenPhoto={() => { const u = publicMediaUrl(photoMenu === "cover" ? (profile?.cover_url ?? null) : (profile?.avatar_url ?? null)); setPhotoMenu(null); if (u) setPhotoOpen(u); }}
        onOpenStory={() => { setPhotoMenu(null); setStoryOpen(true); }}
        onDelete={() => undefined}
      />
      <PhotoViewer url={photoOpen} onClose={() => setPhotoOpen(null)} />
      {storyOpen && hasStory && (
        <StoryViewer
          items={stories}
          startIndex={0}
          me={me}
          onClose={() => setStoryOpen(false)}
          onDeleted={() => setStories([])}
          onSeen={(st) => { if (me && st.user_id !== me) void supabase.from("story_views").insert({ story_id: st.id, viewer_id: me }).then(() => undefined, () => undefined); }}
        />
      )}
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    center: { flex: 1, alignItems: "center", justifyContent: "center" },
    cover: { height: 150, backgroundColor: colors.surface2 },
    coverImg: { width: "100%", height: "100%" },
    back: { position: "absolute", top: 16, right: 16, backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 16, padding: 6 },
    head: { paddingHorizontal: 16, marginTop: -42, gap: 6 },
    avatarWrap: { borderWidth: 3, borderColor: colors.background, borderRadius: 46, alignSelf: "flex-start" },
    nameRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6, marginTop: 6 },
    name: { color: colors.text, fontSize: 20, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    handle: { color: colors.muted, fontSize: 12, textAlign: "right" },
    hideRow: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, marginTop: 8 },
    hideTitle: { color: colors.text, fontSize: 13.5, fontFamily: "Cairo_700Bold", textAlign: "right" },
    hideMeta: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 2 },
    status: { color: colors.goldText, fontSize: 12.5, textAlign: "right" },
    bio: { color: colors.text, fontSize: 13.5, textAlign: "right", lineHeight: 20 },
    metaRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 10, marginTop: 4 },
    meta: { color: colors.muted, fontSize: 11 },
    counts: { flexDirection: "row-reverse", gap: 18, marginTop: 8 },
    count: { color: colors.muted, fontSize: 12 },
    countNum: { color: colors.text, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    actions: { flexDirection: "row-reverse", gap: 8, marginTop: 10 },
    primary: { flex: 1, backgroundColor: colors.gold, borderRadius: 999, height: 42, alignItems: "center", justifyContent: "center" },
    secondary: { backgroundColor: colors.surface3 },
    primaryText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 14 },
    iconBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
    section: { color: colors.muted, fontSize: 12, textAlign: "right" },
    empty: { color: colors.muted, fontSize: 12, textAlign: "right" },
    error: { color: colors.red, fontSize: 12, textAlign: "right" },
    blockNote: { color: colors.red, fontSize: 11.5, textAlign: "right" },
  }),
);
