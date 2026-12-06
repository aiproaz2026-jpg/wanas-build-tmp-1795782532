import { SearchField } from "@/components/search-field";
import { useKeyboardLift } from "@/lib/keyboard-lift";
import { copyText } from "@/lib/copy-text";
import { myProfileLink } from "@/lib/links";
import React, { useCallback, useEffect, useState } from "react";
import { readCache, writeCache } from "@/lib/swr-cache";
import { DrawnIcon } from "@/components/premium-ui";
import { IText } from "@/components/app-icon";
import { HighlightsStrip } from "@/components/highlights-strip";
import { ActivityIndicator, Alert, Linking, Modal, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Image } from "@/components/fast-image";
import { RefreshControl } from "@/components/sound-refresh-control";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenShell, Avatar } from "@/components/wanas-ui";
import { VerificationBadge } from "@/components/verification-badge";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { pickImage, publicMediaUrl } from "@/lib/media";
import { PostCard, type FeedPost } from "@/components/post-card";
import { setUploadStatus, useUploadStatus } from "@/lib/upload-status";
import { uploadWithProgress } from "@/lib/upload";
import { setCachedAvatar, invalidateAvatar } from "@/lib/avatar-cache";
import { getProfile, updateProfile, myEarnings, friendsCount, type PublicProfile, TONES, TONE_LABELS } from "@/lib/social";
import { BADGE_TONES, BADGE_LABELS } from "@/components/verification-badge";
import { ImageCropper } from "@/components/image-cropper";
import { PhotoViewer, PhotoMenu, type PhotoKind } from "@/components/profile-photo-actions";
import { StoryViewer, type ViewerStory } from "@/components/story-viewer";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

import { friendlyError } from "@/lib/error-text";
/**
 * الملف الشخصي (ركن) — القسم 29/30 من الدليل:
 * الغلاف والصورة والاسم والنبذة والرابط والمدينة والعمل والتعليم، شارة التوثيق،
 * أزرار القصة ولوحة المعلومات، ونظام الربح (هدايا ونقاط ونس) مع سجل الأرباح.
 */
const AUDIENCES = [
  { key: "public", label: "للجميع" },
  { key: "friends", label: "للأصدقاء" },
  { key: "private", label: "ليا لوحدي" },
];

export default function ProfileTab() {
  useThemeContext();
  const router = useRouter();
  const { edit: editParam } = useLocalSearchParams<{ edit?: string }>();
  const [uid, setUid] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stats, setStats] = useState({ posts: 0, followers: 0, following: 0, friends: 0 });
  const [earnings, setEarnings] = useState<{ total: number; rows: number }>({ total: 0, rows: 0 });
  const [pendingVerification, setPendingVerification] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  useEffect(() => { if (editParam === "1") setEditOpen(true); }, [editParam]);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [myPosts, setMyPosts] = useState<FeedPost[]>([]);
  // قصصي: لو فيه قصة شغالة، الضغط على الصورة أو الغلاف بيفتحها زي فيسبوك، والتعديل من أيقونة الكاميرا
  const [myStories, setMyStories] = useState<ViewerStory[]>([]);
  const [storyOpen, setStoryOpen] = useState(false);
  // الضغط المطوّل على الصورة/الغلاف: شيت إجراءات + عرض الصورة بملء الشاشة
  const [photoMenu, setPhotoMenu] = useState<PhotoKind | null>(null);
  const [photoOpen, setPhotoOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    void supabase
      .from("stories")
      .select("id, user_id, media_url, media_type, audience, caption, overlays, music, created_at, expires_at")
      .eq("user_id", uid)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: true })
      .then(({ data }) => { if (alive) setMyStories(((data ?? []) as unknown) as ViewerStory[]); }, () => undefined);
    return () => { alive = false; };
  }, [uid]);
  const hasStory = myStories.length > 0;
  const openStory = () => { if (hasStory) setStoryOpen(true); };

  const upload = useUploadStatus();
  useEffect(() => {
    if (upload.state !== "done") return;
    const t = setTimeout(() => setUploadStatus({ state: "idle", percent: 0, kind: null }), 3500);
    return () => clearTimeout(t);
  }, [upload.state]);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [pq, setPq] = useState("");
  const [postTab, setPostTab] = useState<"all" | "image" | "video" | "text">("all");

  const fresh = React.useRef(false);
  useEffect(() => {
    let live = true;
    void readCache<{ uid: string; profile: PublicProfile | null; stats: { posts: number; followers: number; following: number; friends: number }; earnings: { total: number; rows: number }; pending: boolean; avatarUrl: string | null; coverUrl: string | null; myPosts: FeedPost[]; pinnedIds: string[] }>("profile").then((c) => {
      if (!live || !c || fresh.current) return;
      setUid(c.uid); setProfile(c.profile); setStats(c.stats); setEarnings(c.earnings); setPendingVerification(!!c.pending);
      setAvatarUrl(c.avatarUrl); setCoverUrl(c.coverUrl); setMyPosts(c.myPosts ?? []); setPinnedIds(c.pinnedIds ?? []);
      setLoading(false);
    });
    return () => { live = false; };
  }, []);

  const load = useCallback(async () => {
    try {
      const { data: auth } = await supabase.auth.getUser();
      const id = auth.user?.id ?? null;
      setUid(id);
      if (!id) return;
      const p = await getProfile(id);
      setProfile(p);
      const [posts, followers, following, friends, money, vr] = await Promise.all([
        supabase.from("posts").select("id", { count: "exact", head: true }).eq("author_id", id).is("deleted_at", null),
        supabase.from("follows").select("follower_id", { count: "exact", head: true }).eq("followed_id", id),
        supabase.from("follows").select("followed_id", { count: "exact", head: true }).eq("follower_id", id),
        friendsCount(id),
        myEarnings(id),
        supabase.from("verification_requests").select("id").eq("user_id", id).eq("status", "pending").limit(1),
      ]);
      setStats({
        posts: posts.count ?? 0,
        followers: followers.count ?? 0,
        following: following.count ?? 0,
        friends,
      });
      setEarnings({ total: money.total, rows: money.rows.length });
      setPendingVerification((vr.data?.length ?? 0) > 0);
      setAvatarUrl(publicMediaUrl(p?.avatar_url));
      setCoverUrl(publicMediaUrl(p?.cover_url));
      // منشوراتي في ركني — زي الفيسبوك: كل اللي نشرته يظهر هنا الأحدث الأول
      const baseQuery = () =>
        supabase
          .from("posts")
          .select("id, author_id, body, media_type, media_url, media, music, created_at, likes_count, comments_count, views_count, allow_comments, archived_at, audience, profiles!posts_author_id_fkey(username, display_name, is_verified, verification_tone)")
          .eq("author_id", id)
          .is("deleted_at", null)
          .is("archived_at", null)
          .or("music->>hidden_profile.is.null,music->>hidden_profile.neq.true");
      // المثبّت أولًا؛ لو عمود pinned_at لسه مش موجود (migration ما اتشغلتش) نرجع للترتيب العادي
      let { data: myPosts, error: pinErr } = await baseQuery().order("pinned_at", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).limit(50);
      if (pinErr) ({ data: myPosts } = await baseQuery().order("created_at", { ascending: false }).limit(50));
      setMyPosts((myPosts ?? []) as unknown as FeedPost[]);
      const pin = await supabase.from("posts").select("id").eq("author_id", id).not("pinned_at", "is", null).limit(3);
      const pinnedNow = pin.error ? [] : ((pin.data ?? []) as { id: string }[]).map((r) => r.id);
      setPinnedIds(pinnedNow);
      fresh.current = true;
      writeCache("profile", {
        uid: id, profile: p, stats: { posts: posts.count ?? 0, followers: followers.count ?? 0, following: following.count ?? 0, friends },
        earnings: { total: money.total, rows: money.rows.length }, pending: (vr.data?.length ?? 0) > 0,
        avatarUrl: publicMediaUrl(p?.avatar_url), coverUrl: publicMediaUrl(p?.cover_url), myPosts: (myPosts ?? []), pinnedIds: pinnedNow,
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const [pending, setPending] = useState<{ kind: "avatar" | "cover"; picked: Awaited<ReturnType<typeof pickImage>>; original: Awaited<ReturnType<typeof pickImage>> } | null>(null);
  const [cropping, setCropping] = useState<{ kind: "avatar" | "cover"; picked: NonNullable<Awaited<ReturnType<typeof pickImage>>> } | null>(null);
  const [asPost, setAsPost] = useState(true);
  const [hideOnProfile, setHideOnProfile] = useState(false);
  const [caption, setCaption] = useState("");
  const [savingImg, setSavingImg] = useState(false);

  async function changeImage(kind: "avatar" | "cover") {
    if (!uid) return;
    const picked = await pickImage();
    if (!picked) return;
    // محرّر القص والتموضع قبل الرفع (الأصل بيفضل كامل الدقة)
    setCropping({ kind, picked });
  }

  /** حذف صورة الملف الشخصي/الغلاف: بترجع للحرف الأول أو اللون الافتراضي، والملف نفسه بيفضل في التخزين. */
  function removeImage(kind: PhotoKind) {
    Alert.alert(
      kind === "cover" ? "حذف صورة الغلاف؟" : "حذف الصورة الشخصية؟",
      "هترجع للافتراضي، وتقدر تحط صورة تانية في أي وقت.",
      [
        { text: "إلغاء", style: "cancel" },
        {
          text: "حذف",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (!uid) return;
              try {
                await updateProfile(uid, kind === "avatar" ? { avatar_url: null } : { cover_url: null });
                if (kind === "avatar") { setCachedAvatar(uid, null); invalidateAvatar(uid); setAvatarUrl(null); } else { setCoverUrl(null); }
                await load();
              } catch (e) {
                Alert.alert("مش قادر أحذف الصورة", friendlyError(e, "جرّب تاني"));
              }
            })();
          },
        },
      ],
    );
  }

  async function confirmChange() {
    if (!uid || !pending || !pending.picked) return;
    const { kind, picked, original } = pending;
    setSavingImg(true);
    try {
      const path = await uploadWithProgress(uid, picked);
      const media = asPost && original ? await uploadWithProgress(uid, original) : null;
      // تغيير الصورة + المنشور (لو اخترت) في خطوة واحدة على السيرفر، بعنوان، وممكن يبدأ مخفي من ملفك
      const { error: re } = await supabase.rpc("set_profile_image", {
        p_kind: kind, p_path: path, p_media: media, p_title: caption.trim() || null, p_as_post: asPost, p_hide_profile: asPost && hideOnProfile,
      });
      if (re) throw new Error(re.message);
      if (kind === "avatar") setCachedAvatar(uid, path);
      setPending(null);
      await load();
    } catch (e) {
      Alert.alert("مقدرناش نرفع الصورة", friendlyError(e, "جرّب تاني"));
    } finally {
      setSavingImg(false);
    }
  }

  if (loading) {
    return (
      <ScreenShell>
        <ActivityIndicator color={colors.goldText} style={{ marginTop: 60 }} />
      </ScreenShell>
    );
  }

  const name = profile?.display_name || profile?.username || "بدون اسم";

  return (
    <ScreenShell>
      <ImageCropper
        source={cropping?.picked ?? null}
        shape={cropping?.kind === "avatar" ? "circle" : "cover"}
        onCancel={() => setCropping(null)}
        onDone={(cropped) => {
          const c = cropping;
          setCropping(null);
          if (!c) return;
          setCaption(""); setAsPost(true); setHideOnProfile(false);
          setPending({ kind: c.kind, picked: cropped, original: c.picked });
        }}
      />
      <Modal visible={!!pending} transparent animationType="fade" onRequestClose={() => !savingImg && setPending(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", padding: 24 }}>
          <View style={{ backgroundColor: colors.surface, borderRadius: 18, padding: 18, gap: 12 }}>
            <Text style={{ color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold", textAlign: "right" }}>
              {pending?.kind === "avatar" ? "صورتك الشخصية الجديدة" : "صورة الغلاف الجديدة"}
            </Text>
            <View style={{ flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ color: colors.text, fontFamily: "Cairo_600SemiBold" }}>انشر كمنشور</Text>
              <Switch value={asPost} onValueChange={setAsPost} />
            </View>
            {asPost && (
              <TextInput
                value={caption}
                onChangeText={setCaption}
                placeholder={pending?.kind === "avatar" ? "عنوان المنشور (غيّر صورته الشخصية)" : "عنوان المنشور (غيّر صورة الغلاف)"}
                placeholderTextColor={colors.muted}
                style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, color: colors.text, textAlign: "right", fontFamily: "Cairo_400Regular" }}
                maxLength={120}
              />
            )}
            {asPost && (
              <View style={{ flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ color: colors.text, fontFamily: "Cairo_600SemiBold" }}>اخفيه من ملفي (يفضل في الموجز)</Text>
                <Switch value={hideOnProfile} onValueChange={setHideOnProfile} />
              </View>
            )}
            <View style={{ flexDirection: "row-reverse", gap: 10 }}>
              <Pressable onPress={() => void confirmChange()} disabled={savingImg} style={{ flex: 1, backgroundColor: colors.gold, borderRadius: 12, paddingVertical: 11, alignItems: "center" }}>
                {savingImg ? <ActivityIndicator color={colors.ink} /> : <Text style={{ color: colors.ink, fontFamily: "Cairo_700Bold" }}>تأكيد</Text>}
              </Pressable>
              <Pressable onPress={() => setPending(null)} disabled={savingImg} style={{ flex: 1, borderRadius: 12, paddingVertical: 11, alignItems: "center", borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ color: colors.text, fontFamily: "Cairo_600SemiBold" }}>إلغاء</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      {/* هيدر الملف: «الملف» يمين · بحث · قلم · ☰ أقصى الشمال */}
      <View style={styles.head}>
        <Text style={styles.headTitle}>الملف</Text>
        <Pressable onPress={() => router.push("/discover")} hitSlop={8} style={styles.headBtn} accessibilityRole="button" accessibilityLabel="ابحث">
          <Ionicons name="search" size={24} color={colors.text} />
        </Pressable>
        <Pressable onPress={() => setEditOpen(true)} hitSlop={8} style={styles.headBtn} accessibilityRole="button" accessibilityLabel="عدّل ركنك">
          <Ionicons name="create-outline" size={24} color={colors.text} />
        </Pressable>
        <Pressable onPress={() => router.push("/profile-settings" as never)} hitSlop={8} style={styles.headBtn} accessibilityRole="button" accessibilityLabel="إعدادات ركنك">
          <Ionicons name="menu" size={24} color={colors.text} />
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 40 }}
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
      >
        {/* الغلاف */}
        <View style={styles.coverBox}>
          <Pressable style={styles.coverFill} onPress={() => (hasStory ? openStory() : changeImage("cover"))} onLongPress={() => setPhotoMenu("cover")} delayLongPress={350} accessibilityRole="button" accessibilityLabel={hasStory ? "افتح القصة" : "غيّر الغلاف"}>
            {coverUrl ? (
              <Image source={{ uri: coverUrl }} style={styles.cover} resizeMode="cover" />
            ) : (
              <View style={[styles.cover, styles.coverEmpty]} />
            )}
            {hasStory && <View pointerEvents="none" style={styles.coverRing} />}
          </Pressable>
          <Pressable style={styles.coverEdit} onPress={() => changeImage("cover")} accessibilityRole="button" accessibilityLabel="غيّر الغلاف">
            <Ionicons name="camera-outline" size={16} color="#fff" />
            <Text style={styles.coverEditText}>غيّر الغلاف</Text>
          </Pressable>
        </View>

        {/* الصورة والاسم: الصورة بس هي اللي بتدخل على الغلاف، والاسم تحت الغلاف كله */}
        <View style={styles.identity}>
          <Pressable onPress={() => (hasStory ? openStory() : changeImage("avatar"))} onLongPress={() => setPhotoMenu("avatar")} delayLongPress={350} style={[styles.avatarWrap, hasStory ? styles.avatarRing : null]} accessibilityRole="button" accessibilityLabel={hasStory ? "افتح القصة" : "غيّر صورة الملف الشخصي"}>
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} style={styles.avatarImg} />
            ) : (
              <Avatar initial={name[0]} color={colors.surface3} size={84} />
            )}
            <Pressable onPress={() => changeImage("avatar")} hitSlop={8} style={styles.avatarEdit} accessibilityRole="button" accessibilityLabel="غيّر صورة الملف الشخصي">
              <Ionicons name="camera" size={13} color={colors.ink} />
            </Pressable>
          </Pressable>
          <View style={styles.identityText}>
            <View style={styles.nameRow}>
              <Text style={styles.name} numberOfLines={1}>{name}</Text>
              {profile?.is_verified ? <VerificationBadge tone={profile.verification_tone ?? "yellow"} size={18} /> : null}
            </View>
            <Pressable onPress={() => router.push("/account")} accessibilityRole="button" accessibilityLabel="تعديل اسم المستخدم"><View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><Text style={styles.handle} numberOfLines={1}>@{profile?.username ?? "—"}</Text><DrawnIcon name="create-outline" size={14} color={colors.goldText} /></View></Pressable>
            {!!profile?.bio && <Text style={styles.bio}>{profile.bio}</Text>}
            {!!profile?.link_url && (
              <Pressable onPress={() => { const u = (profile.link_url ?? "").trim(); void Linking.openURL(/^https?:\/\//i.test(u) ? u : `https://${u}`).catch(() => undefined); }} accessibilityRole="link">
                <IText style={styles.link}>🔗 {profile.link_url}</IText>
              </Pressable>
            )}
          </View>
        </View>
        {/* الأرقام */}
        <View style={styles.statsCard}>
          <Stat label="منشور" value={stats.posts} />
          <Stat label="متابع" value={stats.followers} onPress={() => router.push({ pathname: "/people-list", params: { kind: "followers" } } as never)} />
          <Stat label="يتابع" value={stats.following} onPress={() => router.push({ pathname: "/people-list", params: { kind: "following" } } as never)} />
          <Stat label="صديق" value={stats.friends} onPress={() => router.push({ pathname: "/people-list", params: { kind: "friends" } } as never)} />
        </View>

        <HighlightsStrip />

        {/* الأزرار */}
        <View style={styles.actions}>
          <Pressable style={styles.primaryBtn} onPress={() => setEditOpen(true)}>
            <DrawnIcon name="create-outline" size={18} color={colors.ink} />
            <Text style={styles.primaryText}>عدّل ركنك</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={() => router.push("/story/new")}>
            <DrawnIcon name="add-circle-outline" size={18} color={colors.goldText} />
            <Text style={styles.secondaryText}>ضيف لقصتك</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={() => router.push("/creator")}>
            <DrawnIcon name="stats-chart-outline" size={18} color={colors.goldText} />
            <Text style={styles.secondaryText}>لوحة المعلومات</Text>
          </Pressable>
        </View>

        <Pressable style={styles.row} onPress={() => router.push("/profile-settings" as never)} accessibilityRole="button" accessibilityLabel="إعدادات ركنك">
          <DrawnIcon name="settings-outline" size={20} color={colors.goldText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>إعدادات ركنك</Text>
            <Text style={styles.rowSub}>التوثيق · الخصوصية · الزوار · رابط ركنك</Text>
          </View>
          <Ionicons name="chevron-back" size={16} color={colors.muted} />
        </Pressable>

        <Pressable style={styles.row} onPress={() => void myProfileLink().then((l) => { if (l) void copyText(l); })} accessibilityRole="button" accessibilityLabel="انسخ رابط ركنك">
          <DrawnIcon name="link-outline" size={20} color={colors.goldText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>انسخ رابط ركنك</Text>
            <Text style={styles.rowSub}>ابعته لأي حد يفتحه على ركنك في ونس</Text>
          </View>
        </Pressable>

        {/* اختصارات الركن: إنجازاتي · الزوار · بطاقتي · لوحة المعلومات */}
        <View style={styles.tiles}>
          {([
            { icon: "trophy-outline", label: "إنجازاتي", to: "/medals" },
            { icon: "eye-outline", label: "الزوار", to: "/visitors" },
            { icon: "qr-code-outline", label: "بطاقتي", to: "/my-card" },
            { icon: "stats-chart-outline", label: "لوحة المعلومات", to: "/creator" },
            { icon: "lock-closed-outline", label: "الخصوصية والقفل", to: "/privacy" },
          ] as const).map((t) => (
            <Pressable key={t.to} style={styles.tile} onPress={() => router.push(t.to as never)} accessibilityRole="button">
              <DrawnIcon name={t.icon} size={20} color={colors.goldText} />
              <Text style={styles.tileText}>{t.label}</Text>
            </Pressable>
          ))}
        </View>

        <Pressable style={styles.row} onPress={() => router.push("/ideas" as never)}>
          <DrawnIcon name="sparkles-outline" size={20} color={colors.goldText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>أفكار جديدة لونس</Text>
            <Text style={styles.rowSub}>لحظات مميزة · الدائرة القريبة · الإنجازات · الحالة المؤقتة</Text>
          </View>
          <Ionicons name="chevron-back" size={16} color={colors.muted} />
        </Pressable>

        <Pressable style={styles.row} onPress={() => router.push("/on-this-day" as never)}>
          <DrawnIcon name="time-outline" size={20} color={colors.goldText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>في مثل هذا اليوم</Text>
            <Text style={styles.rowSub}>منشوراتك وقصصك من نفس التاريخ في السنين اللي فاتت</Text>
          </View>
          <Ionicons name="chevron-back" size={16} color={colors.muted} />
        </Pressable>

        {/* التوثيق */}
        <Pressable style={styles.row} onPress={() => (profile?.is_verified ? router.push("/verification") : setVerifyOpen(true))}>
          <DrawnIcon name="shield-checkmark-outline" size={18} color={colors.goldText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>التوثيق وشارات ونس</Text>
            <Text style={styles.rowSub}>
              {profile?.is_verified
                ? `موثّق · ${TONE_LABELS[profile.verification_tone ?? "yellow"] ?? "شارة ذهبية"}`
                : pendingVerification
                  ? "طلبك تحت المراجعة"
                  : "اطلب التوثيق — الشارة بتتحط بعد المراجعة فقط"}
            </Text>
          </View>
          {profile?.is_verified ? (
            <VerificationBadge tone={profile.verification_tone ?? "yellow"} size={20} />
          ) : (
            <Ionicons name="chevron-back" size={16} color={colors.muted} />
          )}
        </Pressable>

        {/* الربح */}
        <Pressable style={styles.row} onPress={() => router.push("/earnings")}>
          <DrawnIcon name="cash-outline" size={18} color={colors.green} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>نظام الربح ونقاط ونس</Text>
            <Text style={styles.rowSub}>
              {earnings.total > 0
                ? `رصيدك ${earnings.total.toFixed(2)} جنيه من ${earnings.rows} هدية`
                : "لسه مفيش أرباح — الهدايا اللي بتوصلك بتتحول لرصيد"}
            </Text>
          </View>
          <Ionicons name="chevron-back" size={16} color={colors.muted} />
        </Pressable>

        {/* قسم التفاصيل */}
        <Text style={styles.sectionLabel}>التفاصيل</Text>
        <Detail icon="location-outline" label="المدينة" value={profile?.city} onPress={() => setEditOpen(true)} />
        <Detail icon="briefcase-outline" label="العمل" value={profile?.work} onPress={() => setEditOpen(true)} />
        <Detail icon="school-outline" label="التعليم" value={profile?.education} onPress={() => setEditOpen(true)} />
        <Detail icon="heart-outline" label="الحالة الاجتماعية" value={profile?.social_status} onPress={() => setEditOpen(true)} />
        {!!profile?.interests?.length && (
          <View style={styles.interests}>
            {profile.interests.map((i) => (
              <Text key={i} style={styles.chip}>{i}</Text>
            ))}
          </View>
        )}
        <Pressable style={styles.row} onPress={() => router.push(`/user/${uid}`)}>
          <Ionicons name="eye-outline" size={20} color={colors.text} />
          <Text style={styles.rowTitle}>اعرض ركنك زي ما الناس شايفاه</Text>
          <Ionicons name="chevron-back" size={16} color={colors.muted} />
        </Pressable>
        <Pressable style={styles.row} onPress={() => router.push("/account")}>
          <Ionicons name="person-circle-outline" size={20} color={colors.text} />
          <Text style={styles.rowTitle}>الحساب وبياناتي</Text>
          <Ionicons name="chevron-back" size={16} color={colors.muted} />
        </Pressable>
        {upload.state === "done" && (
          <View style={{ backgroundColor: "#000", borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, flexDirection: "row-reverse", alignItems: "center", gap: 8 }} accessibilityLiveRegion="polite">
            <Ionicons name="checkmark-circle" size={18} color={colors.gold} />
            <Text style={{ color: "#fff", fontSize: 13 }}>تم نشر منشورك على ركنك</Text>
          </View>
        )}
        {/* منشوراتي */}
        <Text style={styles.sectionLabel}>منشوراتي</Text>
        {myPosts.length === 0 ? (
          <View style={styles.emptyPosts}>
            <Ionicons name="create-outline" size={22} color={colors.muted} />
            <Text style={styles.emptyPostsText}>لسه مفيش منشورات — أول حاجة تنشرها هتظهر هنا وفي آخر الأخبار.</Text>
            <Pressable style={styles.primaryBtn} onPress={() => router.push("/post/new")}>
              <Ionicons name="add" size={18} color={colors.ink} />
              <Text style={styles.primaryText}>اكتب منشور</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <SearchField value={pq} onChangeText={setPq} placeholder="دوّر في منشوراتك" />
            <View style={{ flexDirection: "row-reverse", gap: 8 }}>
              {([["all", "الكل"], ["image", "صور"], ["video", "فيديو"], ["text", "كتابة"]] as const).map(([k, l]) => (
                <Pressable key={k} onPress={() => setPostTab(k)} style={{ minHeight: 40, paddingHorizontal: 16, justifyContent: "center", borderRadius: 999, borderWidth: 1, borderColor: postTab === k ? colors.gold : colors.border, backgroundColor: postTab === k ? colors.gold : colors.surface }} accessibilityRole="button">
                  <Text style={{ color: postTab === k ? colors.ink : colors.text, fontSize: 13 }}>{l}</Text>
                </Pressable>
              ))}
              <Pressable onPress={() => router.push("/tagged-posts" as never)} style={{ minHeight: 40, paddingHorizontal: 16, justifyContent: "center", borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }} accessibilityRole="button">
                <Text style={{ color: colors.text, fontSize: 13 }}>متوسم فيها</Text>
              </Pressable>
            </View>
            {pinnedIds.length > 0 && postTab === "all" && (
              <Text style={{ color: colors.goldText, fontSize: 12, textAlign: "right" }}>مثبّتة · {pinnedIds.length} من 3</Text>
            )}
            {myPosts
              .filter((p) => {
                const t = (p.media_type ?? "").toLowerCase();
                const okType = postTab === "all" || (postTab === "image" ? t === "image" : postTab === "video" ? t === "video" : !t);
                const q = pq.trim().toLowerCase();
                return okType && (!q || String(p.body ?? "").toLowerCase().includes(q));
              })
              .map((item) => <PostCard key={item.id} post={item} />)}
          </>
        )}
      </ScrollView>

      {uid && (
        <EditSheet
          visible={editOpen}
          uid={uid}
          profile={profile}
          onClose={() => setEditOpen(false)}
          onSaved={async () => {
            setEditOpen(false);
            await load();
          }}
        />
      )}
      {uid && (
        <VerifySheet
          visible={verifyOpen}
          uid={uid}
          onClose={() => setVerifyOpen(false)}
          onSent={() => {
            setPendingVerification(true);
            setVerifyOpen(false);
          }}
        />
      )}
      <PhotoMenu
        kind={photoMenu ?? "avatar"}
        open={photoMenu !== null}
        hasPhoto={!!(photoMenu === "cover" ? coverUrl : avatarUrl)}
        hasStory={hasStory}
        canEdit
        onClose={() => setPhotoMenu(null)}
        onChange={() => { const k = photoMenu; setPhotoMenu(null); if (k) void changeImage(k); }}
        onOpenPhoto={() => { const u = photoMenu === "cover" ? coverUrl : avatarUrl; setPhotoMenu(null); if (u) setPhotoOpen(u); }}
        onOpenStory={() => { setPhotoMenu(null); openStory(); }}
        onDelete={() => { const k = photoMenu; setPhotoMenu(null); if (k) removeImage(k); }}
      />
      <PhotoViewer url={photoOpen} onClose={() => setPhotoOpen(null)} />
      {storyOpen && hasStory && (
        <StoryViewer
          items={myStories}
          startIndex={0}
          me={uid}
          onClose={() => setStoryOpen(false)}
          onDeleted={() => { setStoryOpen(false); setMyStories([]); void load(); }}
          onSeen={() => undefined}
        />
      )}
    </ScreenShell>
  );
}

function Stat({ label, value, onPress }: { label: string; value: number; onPress?: () => void }) {
  return (
    <Pressable style={styles.stat} onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </Pressable>
  );
}

function Detail({ icon, label, value, onPress }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; value?: string | null; onPress: () => void }) {
  return (
    <Pressable style={styles.row} onPress={onPress}>
      <DrawnIcon name={icon} size={20} color={colors.text} />
      <Text style={styles.rowTitle}>{label}</Text>
      <Text style={styles.rowValue}>{value || "عيّن"}</Text>
    </Pressable>
  );
}

function EditSheet({
  visible,
  uid,
  profile,
  onClose,
  onSaved,
}: {
  visible: boolean;
  uid: string;
  profile: PublicProfile | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { lift } = useKeyboardLift();
  const [name, setName] = useState(profile?.display_name ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [link, setLink] = useState(profile?.link_url ?? "");
  const [city, setCity] = useState(profile?.city ?? "");
  const [work, setWork] = useState(profile?.work ?? "");
  const [education, setEducation] = useState(profile?.education ?? "");
  const [status, setStatus] = useState(profile?.social_status ?? "");
  const [audience, setAudience] = useState(profile?.default_audience ?? "public");
  const [interests, setInterests] = useState<string[]>(profile?.interests ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const INTEREST_OPTIONS = ["موسيقى", "أفلام", "ألعاب", "رياضة", "قراية", "سفر", "طبخ", "تصوير"];

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await updateProfile(uid, {
        display_name: name.trim() || null,
        bio: bio.trim() || null,
        link_url: link.trim() || null,
        city: city.trim() || null,
        work: work.trim() || null,
        education: education.trim() || null,
        social_status: status.trim() || null,
        default_audience: audience,
        interests,
        updated_at: new Date().toISOString(),
      });
      onSaved();
    } catch (e) {
      setError(friendlyError(e, "الحفظ فشل"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.sheetBackdrop, { paddingBottom: lift }]}>
        <View style={styles.sheet}>
          <View style={styles.sheetHead}>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={colors.text} />
            </Pressable>
            <Text style={styles.sheetTitle}>عدّل ركنك</Text>
            <Pressable onPress={save} disabled={busy}>
              {busy ? <ActivityIndicator color={colors.goldText} /> : <Text style={styles.save}>حفظ</Text>}
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
            <Field label="الاسم الظاهر" value={name} onChange={setName} />
            <Field label="نبذة مختصرة" value={bio} onChange={setBio} multiline />
            <Field label="رابط خارجي" value={link} onChange={setLink} />
            <Field label="المدينة" value={city} onChange={setCity} />
            <Field label="العمل" value={work} onChange={setWork} />
            <Field label="التعليم" value={education} onChange={setEducation} />
            <Field label="الحالة الاجتماعية" value={status} onChange={setStatus} />
            <Text style={styles.fieldLabel}>الافتراضي لمنشوراتك الجديدة</Text>
            <View style={styles.chipRow}>
              {AUDIENCES.map((a) => (
                <Pressable key={a.key} onPress={() => setAudience(a.key)} style={[styles.chip, audience === a.key && styles.chipActive]}>
                  <Text style={[styles.chipText, audience === a.key && styles.chipTextActive]}>{a.label}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.fieldLabel}>الاهتمامات</Text>
            <View style={styles.chipRow}>
              {INTEREST_OPTIONS.map((i) => {
                const on = interests.includes(i);
                return (
                  <Pressable
                    key={i}
                    onPress={() => setInterests((prev) => (on ? prev.filter((x) => x !== i) : [...prev, i]))}
                    style={[styles.chip, on && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, on && styles.chipTextActive]}>{i}</Text>
                  </Pressable>
                );
              })}
            </View>
            {!!error && <Text style={styles.error}>{error}</Text>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Field({ label, value, onChange, multiline }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean }) {
  return (
    <View style={{ gap: 5 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={label}
        placeholderTextColor={colors.muted}
        multiline={multiline}
        style={[styles.input, multiline && { minHeight: 80, textAlignVertical: "top" }]}
      />
    </View>
  );
}

function VerifySheet({ visible, uid, onClose, onSent }: { visible: boolean; uid: string; onClose: () => void; onSent: () => void }) {
  const { lift } = useKeyboardLift();
  const [reason, setReason] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (reason.trim().length < 10) {
      setError("اكتب سبب واضح (10 حروف على الأقل) عشان المراجعة.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: err } = await supabase.from("verification_requests").insert({ user_id: uid, reason: reason.trim(), link_url: link.trim() || null });
      if (err) throw err;
      onSent();
    } catch (e) {
      setError(friendlyError(e, "مقدرناش نبعت الطلب"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.sheetBackdrop, { paddingBottom: lift }]}>
        <View style={styles.sheet}>
          <View style={styles.sheetHead}>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={colors.text} />
            </Pressable>
            <Text style={styles.sheetTitle}>طلب توثيق</Text>
            <View style={{ width: 40 }} />
          </View>
          <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 30 }}>
            <Text style={styles.hint}>
              شارات ونس الخمستاشر لون بتتحط بعد مراجعة الطلب فقط — مفيش حد يقدر يزوّرها من التطبيق.
            </Text>
            <View style={styles.toneRow}>
              {BADGE_TONES.map((t) => (
                <View key={t} style={{ alignItems: "center", gap: 4, minWidth: 48 }}>
                  <VerificationBadge tone={t} size={26} />
                  <Text style={styles.toneText}>{BADGE_LABELS[t]}</Text>
                </View>
              ))}
            </View>
            <Field label="ليه محتاج التوثيق؟" value={reason} onChange={setReason} multiline />
            <Field label="رابط يوضح نشاطك (اختياري)" value={link} onChange={setLink} />
            {!!error && <Text style={styles.error}>{error}</Text>}
            <Pressable style={styles.primaryBtn} onPress={send} disabled={busy}>
              {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryText}>ابعت الطلب</Text>}
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    emptyPosts: { alignItems: "center", gap: 10, padding: 20, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    emptyPostsText: { color: colors.muted, fontSize: 12, textAlign: "center", lineHeight: 20 },
    coverBox: { height: 150 },
    coverFill: { width: "100%", height: "100%" },
    coverRing: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, borderWidth: 3, borderColor: colors.gold },
    cover: { width: "100%", height: "100%" },
    coverEmpty: { backgroundColor: colors.surface2 },
    coverEdit: { position: "absolute", bottom: 10, left: 10, flexDirection: "row-reverse", alignItems: "center", gap: 5, backgroundColor: "rgba(0,0,0,0.55)", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12 },
    coverEditText: { color: "#fff", fontSize: 11 },
    topAction: { position: "absolute", top: 10, right: 12, backgroundColor: "rgba(0,0,0,0.45)", padding: 7, borderRadius: 14 },
    head: { flexDirection: "row-reverse", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8 },
    headTitle: { flex: 1, color: colors.text, fontSize: 20, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    headBtn: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 19 },
    identity: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, marginTop: 0 },
    identityText: { flex: 1, gap: 2, paddingTop: 6 },
    avatarWrap: { width: 88, height: 88, borderRadius: 44, borderWidth: 3, borderColor: colors.background, overflow: "visible", marginTop: -44 },
    avatarRing: { borderColor: colors.gold, borderWidth: 3.5 },
    avatarImg: { width: 84, height: 84, borderRadius: 42 },
    avatarEdit: { position: "absolute", bottom: 0, left: 0, width: 26, height: 26, borderRadius: 13, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    nameRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
    name: { color: colors.text, fontSize: 19, fontFamily: "Cairo_900Black", fontWeight: "900", textAlign: "right" },
    handle: { color: colors.muted, fontSize: 12, textAlign: "right" },
    bio: { color: colors.text, fontSize: 12.5, textAlign: "right", marginTop: 4, lineHeight: 19 },
    link: { color: colors.goldText, fontSize: 12, textAlign: "right" },
    statsCard: { flexDirection: "row-reverse", justifyContent: "space-around", backgroundColor: colors.surface, borderRadius: 24, marginHorizontal: 16, marginTop: 14, paddingVertical: 12, borderWidth: 1, borderColor: colors.border },
    stat: { alignItems: "center", gap: 2 },
    statValue: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    statLabel: { color: colors.muted, fontSize: 11 },
    tiles: { flexDirection: "row-reverse", gap: 8, paddingHorizontal: 16, marginTop: 12 },
    tile: { flex: 1, minHeight: 72, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", gap: 6 },
    tileText: { color: colors.text, fontSize: 11, textAlign: "center" },
    actions: { flexDirection: "row-reverse", gap: 8, paddingHorizontal: 16, marginTop: 14, flexWrap: "wrap" },
    primaryBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 14, height: 44, flexGrow: 1 },
    primaryText: { color: colors.ink, fontSize: 13.5, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    secondaryBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 5, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, height: 44 },
    secondaryText: { color: colors.goldText, fontSize: 12.5 },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: colors.border, marginHorizontal: 16, marginTop: 10 },
    rowTitle: { color: colors.text, fontSize: 13.5, textAlign: "right", flexShrink: 1 },
    rowSub: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 2 },
    rowValue: { color: colors.muted, fontSize: 11.5, marginRight: "auto" },
    sectionLabel: { color: colors.muted, fontSize: 12, textAlign: "right", marginHorizontal: 20, marginTop: 18 },
    interests: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6, marginHorizontal: 16, marginTop: 10 },
    chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
    chipActive: { backgroundColor: colors.gold, borderColor: colors.gold },
    chipText: { color: colors.muted, fontSize: 12 },
    chipTextActive: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    chipRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
    sheetBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
    sheet: { backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, maxHeight: "88%", gap: 12 },
    sheetHead: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
    sheetTitle: { color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    save: { color: colors.goldText, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    fieldLabel: { color: colors.muted, fontSize: 11.5, textAlign: "right" },
    input: { backgroundColor: colors.surface2, borderRadius: 12, borderWidth: 1, borderColor: colors.border, color: colors.text, padding: 12, textAlign: "right", fontSize: 13.5 },
    error: { color: colors.red, fontSize: 12, textAlign: "right" },
    hint: { color: colors.muted, fontSize: 11.5, textAlign: "right", lineHeight: 18 },
    toneRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 10, justifyContent: "center", paddingHorizontal: 6 },
    toneText: { color: colors.muted, fontSize: 9.5 },
  }),
);
