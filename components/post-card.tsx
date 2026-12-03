import { DrawnIcon } from "@/components/premium-ui";
import { softDone } from "@/lib/soft-done";
import { SoftBoundary } from "@/components/soft-boundary";
import { wanasShareText, wanasWebLink, wanasAppLink } from "@/lib/links";
import { copyText } from "@/lib/copy-text";
import { PollBox } from "@/components/poll-box";
import { HiddenNotice, isHiddenBody } from "@/components/hidden-notice";
import { IText } from "@/components/app-icon";
import { QuickVoiceComment } from "@/components/quick-voice-comment";
import { SeeMoreText } from "@/components/see-more-text";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, StyleSheet, Alert, ActivityIndicator, Modal, FlatList, Image } from "react-native";
import { usePeerPref } from "@/lib/peer-prefs";
import { shareWanas } from "@/lib/share";
import { Pressable } from "@/components/sound-pressable";
import * as ExpoLinking from "expo-linking";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import { processVideo, type Quality } from "@/lib/video-process";
import { downloadPostMedia } from "@/lib/download";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { WhoReactedSheet } from "@/components/who-reacted-sheet";
import { Avatar, VerificationBadge } from "@/components/wanas-ui";
import { ReactionPicker, type Anchor } from "@/components/ReactionPicker";
import { colors, reactions, type ReactionType } from "@/constants/wanas";
import { ReactionIcon } from "@/components/reaction-icon";
import { ShareSheet } from "@/components/share-sheet";
import { supabase } from "@/lib/supabase";
import { areFriends } from "@/lib/social";
import { playReactionSound } from "@/lib/reactions";
import { translateText, getAutoSuggest, getTargetLang, sameScriptAsTarget } from "@/lib/translate";
import { PostActionsSheet } from "@/components/post-actions";
import { ImageViewer, PostMedia } from "@/components/post-media";
import { PostCarousel, PostCarouselViewer } from "@/components/post-carousel";
import { postMediaItems } from "@/lib/post-media-items";
import { FilterLayers } from "@/components/media-filters";
import { TextCard } from "@/components/text-cards";
import { MusicChip, type MusicMeta } from "@/components/music-chip";
import { themedStyles } from "@/lib/theme-runtime";
import { publicMediaUrl, saveToGallery } from "@/lib/media";
import { showSnack } from "@/lib/dialog";
import { usePlaybackUrl, type Renditions } from "@/lib/video-renditions";

export type FeedPost = {
  audience?: string | null;
  id: string;
  author_id: string;
  body: string | null;
  media_type: string | null;
  media_url?: string | null;
  /** عناصر المنشور المتعددة (كاروسيل) — أول عنصر مكرر في media_url للتوافق. */
  media?: unknown;
  music?: (MusicMeta & { filter?: string; strength?: number; card?: string; dl?: "all" | "friends" | "me"; wm?: number; vc?: string; ai?: number; rd?: Renditions; remix_of?: string; remix_credit?: string | null }) | null;
  created_at: string;
  likes_count: number | null;
  comments_count: number | null;
  views_count?: number | null;
  profiles?: {
    username: string;
    display_name: string | null;
    is_verified: boolean | null;
    verification_tone: string | null;
  } | null;
};

type ReactionRow = { post_id: string; user_id: string; reaction: string };

/**
 * كارت المنشور: تفاعلات ونس التسعة حقيقية في قاعدة البيانات،
 * عدادات من `posts`، وترجمة فورية للنص باللغة اللي اختارها المستخدم.
 */
const CLOSE_FRAME = "#C19A6B"; // إطار منشورات الدائرة القريبة: نفس لون حلقة القصة (لبني)

const fmtViews = (n: number | null | undefined) => { const v = n ?? 0; return v >= 1000000 ? (v / 1000000).toFixed(1) + "M" : v >= 1000 ? (v / 1000).toFixed(1) + "K" : String(v); };

function PostCardImpl(props: { post: FeedPost; onPressAuthor?: () => void }) {
  return (
    <SoftBoundary name="PostCard" resetKey={props.post?.id}>
      <PostCardInner {...props} />
    </SoftBoundary>
  );
}

function PostCardInner({ post, onPressAuthor }: { post: FeedPost; onPressAuthor?: () => void }) {
  const router = useRouter();
  const [viewerOpen, setViewerOpen] = useState(false);
  // العرض النظيف: لمسة واحدة على الفيديو بتخفي الكابشن وأزرار التفاعل (زي الفيديو المرجعي)
  const [videoClean, setVideoClean] = useState(false);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const author = post.profiles;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor>(null);
  const reactBtn = useRef<View>(null);
  const [mine, setMine] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(post.likes_count ?? 0);
  const [busy, setBusy] = useState(false);
  const [translated, setTranslated] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [wmSrc, setWmSrc] = useState<string | null>(null);
  const wmRef = useRef<View>(null);
  const badgeRef = useRef<View>(null);
  const [badgeOn, setBadgeOn] = useState(false);
  const endRef = useRef<View>(null);
  const [endOn, setEndOn] = useState(false);
  async function makeEndCard(): Promise<string | null> {
    setEndOn(true);
    await new Promise((r) => setTimeout(r, 400));
    try { return await captureRef(endRef, { format: "png", result: "tmpfile" }); } catch { return null; } finally { setEndOn(false); }
  }
  const [qOpen, setQOpen] = useState(false);
  const qResolve = useRef<((q: Quality | null) => void) | null>(null);
  function askQuality(): Promise<Quality | null> {
    return new Promise((resolve) => { qResolve.current = resolve; setQOpen(true); });
  }
  function pickQuality(q: Quality | null) { setQOpen(false); qResolve.current?.(q); qResolve.current = null; }
  async function makeBadge(): Promise<string | null> {
    setBadgeOn(true);
    await new Promise((r) => setTimeout(r, 120));
    try { return await captureRef(badgeRef, { format: "png", result: "tmpfile" }); } catch { return null; } finally { setBadgeOn(false); }
  }
  const wmDone = useRef<((u: string | null) => void) | null>(null);
  /** علامة مائية «@username · WANAS» على صور الغير قبل الحفظ (الفيديو بيتنزّل كما هو). */
  function watermark(uri: string): Promise<string | null> {
    return new Promise((resolve) => {
      wmDone.current = resolve;
      setWmSrc(uri);
      setTimeout(() => { if (wmDone.current) { wmDone.current(null); wmDone.current = null; setWmSrc(null); } }, 8000);
    });
  }
  async function onWmLoad() {
    try {
      const out = await captureRef(wmRef, { format: "jpg", quality: 0.95, result: "tmpfile" });
      wmDone.current?.(out);
    } catch { wmDone.current?.(null); }
    wmDone.current = null;
    setWmSrc(null);
  }
  const cardRef = useRef<View>(null);
  const hasCard = !!post.music?.card && !post.media_url;
  const [meId, setMeId] = useState<string | null>(null);
  // العلامة المائية: لوجو البرنامج واسمه، واسم الحساب اللي بينزّل كسطر صغير تحته
  const [meUsername, setMeUsername] = useState<string | null>(null);
  // العلامة المائية: لوجو ونس + «WANAS · ونس» + اسم الحساب اللي الفيديو اتحمل منه.
  // (مصدر الاسم لسه بيتأكد من عبدالله — بيتغير من السطر ده لوحده)
  const wmHandle = post.profiles?.username ? `@${post.profiles.username}` : meUsername ? `@${meUsername}` : null;
  // اختيارات صاحب المنشور (من الإعدادات): المشاركة والحفظ وإظهار الأعداد والتنزيل
  const theirKind = post.media_type === "video" ? "clips" : "posts";
  const notMine = !!meId && meId !== post.author_id;
  const ownerAllowShare = usePeerPref(post.author_id, "posts", "allowShare", true);
  const ownerAllowSave = usePeerPref(post.author_id, "posts", "allowSave", true);
  const ownerShowCounts = usePeerPref(post.author_id, "posts", "showCounts", true);
  const ownerShowViews = usePeerPref(post.author_id, "clips", "showViews", true);
  const ownerAllowDl = usePeerPref(post.author_id, "clips", "allowDownload", true);
  const hideCounts = notMine && (!ownerShowCounts || (theirKind === "clips" && !ownerShowViews));
  // جودة العرض: نسخة 720/480 لو موجودة، أو الأصلية، حسب الاختيار/الشبكة
  const playback = usePlaybackUrl(post.media_url ?? null, (post.music as { rd?: Renditions } | null | undefined)?.rd);
  const mediaItems = useMemo(() => postMediaItems(post), [post]);
  const carousel = mediaItems.length > 1;
  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => setMeId(data.user?.id ?? null));
  }, []);
  useEffect(() => {
    if (!meId) return;
    void supabase
      .from("profiles")
      .select("username")
      .eq("id", meId)
      .maybeSingle()
      .then(({ data }) => setMeUsername((data as { username?: string | null } | null)?.username ?? null), () => undefined);
  }, [meId]);
  // تسجيل مشاهدة المنشور (السيرفر بيتجاهل صاحب المنشور ومشاهدات أقل من ٣٠ دقيقة)
  useEffect(() => {
    if (!post.id) return;
    const t = setTimeout(() => { void supabase.rpc("record_post_view", { p_post: post.id }).then(() => undefined, () => undefined); }, 1500);
    return () => clearTimeout(t);
  }, [post.id]);

  /** مشاركة المنشور برا ونس (قائمة المشاركة بتاعة النظام). */
  const [shareOpen, setShareOpen] = useState(false);
  function sharePost() { setShareOpen(true); }
  const [orig, setOrig] = useState<FeedPost | null>(null);
  const remixOfId = (post.music as { remix_of?: string } | null | undefined)?.remix_of ?? null;
  const remixCreditName = (post.music as { remix_credit?: string } | null | undefined)?.remix_credit ?? null;
  const sharedId = (post.music as { shared_post_id?: string } | null | undefined)?.shared_post_id;
  useEffect(() => {
    if (!sharedId) return;
    void supabase.from("posts").select("id, author_id, body, media_type, media_url, media, music, created_at, likes_count, comments_count, audience, profiles!posts_author_id_fkey(username, display_name, is_verified, verification_tone)").eq("id", sharedId).is("deleted_at", null).maybeSingle().then(({ data }) => setOrig((data as unknown as FeedPost) ?? null));
  }, [sharedId]);

  /** تصدير بطاقة النص كصورة PNG ومشاركتها/حفظها. */
  async function exportCard() {
    try {
      if (!cardRef.current) return;
      const uri = await captureRef(cardRef, { format: "png", quality: 1, result: "tmpfile" });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: "image/png" });
      else softDone();
    } catch (e) {
      Alert.alert("التصدير مش تم", e instanceof Error ? e.message : "جرّب تاني");
    }
  }

  /** تنزيل ميديا المنشور — بعد فحص الخصوصية والحظر، وبعدها قائمة النظام للحفظ في الجهاز. */
  async function downloadMedia() {
    if (!post.media_url) {
      Alert.alert("مفيش حاجة تتنزّل", "المنشور ده مفيهوش صورة أو فيديو أو ملف.");
      return;
    }
    const scope = (post.music as { dlt?: Record<string, "all" | "friends" | "me"> } | null | undefined)?.dlt?.[post.media_type ?? ""] ?? post.music?.dl;
    const mineP = !!meId && meId === post.author_id;
    if (!mineP && scope === "me") {
      Alert.alert("التنزيل مقفول", "صاحب المنشور مش سامح بتنزيل المحتوى ده.");
      return;
    }
    if (!mineP && scope === "friends") {
      const ok = meId ? await areFriends(meId, post.author_id).catch(() => false) : false;
      if (!ok) {
        Alert.alert("للأصدقاء بس", "التنزيل متاح لأصدقاء صاحب المنشور فقط.");
        return;
      }
    }
    const isVideo = (post.media_type ?? "").toLowerCase() === "video";
    let quality: Quality = "original";
    if (isVideo) {
      const q = await askQuality();
      if (!q) return;
      quality = q;
    }
    setDownloading(true);
    try {
      const name = post.media_url.split("/").pop() ?? `wanas-${post.id}`;
      const res = await downloadPostMedia(post.id, post.media_url, name, { gallery: false });
      if (!res.ok || !res.uri) {
        Alert.alert("التنزيل مش تم", res.message ?? "جرّب تاني");
        return;
      }
      let finalUri = res.uri;
      if (post.music?.wm !== 0 && (post.media_type ?? "").toLowerCase() === "image") {
        const w = await watermark(res.uri);
        if (w) finalUri = w;
      }
      if (isVideo && (quality !== "original" || post.music?.wm !== 0)) {
        const wmOn = post.music?.wm !== 0;
        const badge = wmOn ? await makeBadge() : null;
        const endCard = wmOn ? await makeEndCard() : null;
        const processed = await processVideo(res.uri, { quality, badgePng: badge, endCardPng: endCard });
        if (processed) finalUri = processed;
        else if (post.music?.wm !== 0) { showSnack("معالجة العلامة المائية فشلت، اتحفظ الفيديو بدونها"); }
      }
      // التقدّم والحفظ والفتح بيظهروا في DownloadBar (بايتات حقيقية)
      if (await saveToGallery(finalUri)) showSnack("اتحفظ في المعرض");
      else if (/^(image|video|audio)$/i.test(post.media_type ?? "")) showSnack("مقدرناش نحفظ في المعرض، اتأكد من إذن الصور");
    } catch (e) {
      Alert.alert("التنزيل مش تم", e instanceof Error ? e.message : "جرّب تاني");
    } finally {
      setDownloading(false);
    }
  }

  const [whoOpen, setWhoOpen] = useState<string | null | false>(false);
  const showWho = (type: string | null) => setWhoOpen(type);

  const loadReactions = useCallback(async () => {
    const { data } = await supabase
      .from("post_reactions")
      .select("post_id, user_id, reaction")
      .eq("post_id", post.id)
      .limit(500);
    const rows = (data ?? []) as ReactionRow[];
    const next: Record<string, number> = {};
    rows.forEach((r) => {
      next[r.reaction] = (next[r.reaction] ?? 0) + 1;
    });
    setCounts(next);
    const { data: auth } = await supabase.auth.getUser();
    const me = rows.find((r) => r.user_id === auth.user?.id);
    setMine(me?.reaction ?? null);
  }, [post.id]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (active) await loadReactions();
    })();
    return () => {
      active = false;
    };
  }, [loadReactions]);

  async function react(type: ReactionType) {
    if (busy) return;
    setBusy(true);
    playReactionSound(type);
    const previous = mine;
    // تحديث متفائل، ويرجع لو الخادم رفض
    setMine(type);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("محتاج تسجيل دخول");
      const { error } = await supabase
        .from("post_reactions")
        .upsert({ post_id: post.id, user_id: uid, reaction: type }, { onConflict: "post_id,user_id" });
      if (error) throw error;
      await loadReactions();
      const { data: fresh } = await supabase.from("posts").select("likes_count").eq("id", post.id).maybeSingle();
      if (typeof fresh?.likes_count === "number") setTotal(fresh.likes_count);
    } catch (e) {
      setMine(previous);
      Alert.alert("التفاعل مش اتحفظ", e instanceof Error ? e.message : "جرّب تاني بعد شوية");
    } finally {
      setBusy(false);
    }
  }

  async function unreact() {
    if (busy) return;
    setBusy(true);
    const previous = mine;
    setMine(null);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("الجلسة انتهت — سجّل دخولك تاني");
      const { error } = await supabase.from("post_reactions").delete().eq("post_id", post.id).eq("user_id", uid);
      if (error) throw error;
      await loadReactions();
    } catch (e) {
      setMine(previous);
      Alert.alert("مقدرناش نشيل التفاعل", e instanceof Error ? e.message : "جرّب تاني بعد شوية");
    } finally {
      setBusy(false);
    }
  }

  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let on = true;
    void (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user?.id) return;
      const { data } = await supabase.from("saves").select("post_id").eq("user_id", u.user.id).eq("post_id", post.id).maybeSingle();
      if (on) setSaved(!!data);
    })().catch(() => undefined);
    return () => { on = false; };
  }, [post.id]);

  async function quickSave() {
    const next = !saved;
    setSaved(next); // فورًا: الأيقونة تتلون من غير رسالة
    try {
      const { data: u } = await supabase.auth.getUser();
      const uid = u.user?.id;
      if (!uid) throw new Error("no user");
      const { error } = next
        ? await supabase.from("saves").upsert({ user_id: uid, post_id: post.id })
        : await supabase.from("saves").delete().eq("user_id", uid).eq("post_id", post.id);
      if (error) throw error;
    } catch {
      setSaved(!next);
    }
  }

  const [suggestTr, setSuggestTr] = useState(false);
  useEffect(() => {
    if (!post.body) return;
    let on = true;
    void (async () => {
      if (!(await getAutoSuggest())) return;
      const target = await getTargetLang();
      if (on) setSuggestTr(!sameScriptAsTarget(post.body ?? "", target));
    })().catch(() => undefined);
    return () => { on = false; };
  }, [post.body]);

  async function toggleTranslate() {
    if (!post.body) return;
    if (translated) {
      setTranslated(null);
      return;
    }
    setTranslating(true);
    try {
      const out = await translateText(post.body);
      if (out) setTranslated(out);
      else Alert.alert("الترجمة مش متاحة دلوقتي", "اتأكد من الإنترنت وجرّب تاني.");
    } finally {
      setTranslating(false);
    }
  }

  const mineMeta = reactions.find((r) => r.type === mine);
  const chips = reactions.filter((r) => (counts[r.type] ?? 0) > 0);

  return (
    <View style={[styles.card, post.audience === "close_friends" && { borderColor: CLOSE_FRAME, borderWidth: 2 }]}>
      {post.audience === "close_friends" && (
        <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 6 }}>
          <DrawnIcon name="heart-circle-outline" size={14} color={CLOSE_FRAME} />
          <Text style={{ color: CLOSE_FRAME, fontSize: 11.5, fontFamily: "Cairo_700Bold" }}>للمقرّبين بس</Text>
        </View>
      )}
      <Pressable style={styles.header} onPress={() => (onPressAuthor ? onPressAuthor() : router.push({ pathname: "/user/[id]", params: { id: post.author_id } }))}>
        <Avatar initial={(author?.display_name ?? author?.username ?? "و")[0]} color={colors.surface3} size={42} userId={post.author_id} />
        <View style={{ flex: 1 }}>
          <View style={styles.nameRow}>
            <Text style={styles.authorName}>{author?.display_name ?? author?.username ?? "مستخدم ونس"}</Text>
            {author?.is_verified && <VerificationBadge tone={(author.verification_tone as "yellow") ?? "yellow"} small />}
          </View>
          <Text style={styles.time}>{new Date(post.created_at).toLocaleString("ar-EG-u-nu-latn")}</Text>
        </View>
        <Pressable onPress={() => setMenuOpen(true)} hitSlop={10} accessibilityLabel="خيارات المنشور">
          <Ionicons name="ellipsis-horizontal" size={20} color={colors.muted} />
        </Pressable>
      </Pressable>

      {!videoClean && !!post.body && (
        <Pressable onPress={() => router.push({ pathname: "/post/[id]", params: { id: post.id } })} onLongPress={() => { if (!isHiddenBody(post.body)) void copyText(post.body).then((ok) => { if (ok) Alert.alert("اتنسخ", "نص المنشور اتنسخ."); }); }}>
          {isHiddenBody(post.body) ? <HiddenNotice /> : post.music?.card && !post.media_url ? <View ref={cardRef} collapsable={false}><TextCard text={post.body} styleKey={post.music.card} compact /></View> : <SeeMoreText text={post.body} style={styles.body} />}
        </Pressable>
      )}
      <PollBox postId={post.id} />
      {!!translated && (
        <View style={styles.translatedBox}>
          <Ionicons name="language-outline" size={14} color={colors.goldText} />
          <Text style={styles.translated}>{translated}</Text>
        </View>
      )}
      {!!remixOfId && (
        <Pressable onPress={() => router.push({ pathname: "/post/[id]", params: { id: remixOfId } })} style={styles.remixRow} accessibilityLabel="المنشور الأصلي في الريميكس">
          <Ionicons name="git-compare-outline" size={14} color={colors.goldText} />
          <Text style={styles.remixText}>ريميكس مع {remixCreditName ? `@${remixCreditName}` : "صاحب الأصل"}</Text>
          <Ionicons name="chevron-back" size={13} color={colors.muted} />
        </Pressable>
      )}
      {!!sharedId && (
        <Pressable onPress={() => router.push({ pathname: "/post/[id]", params: { id: sharedId } })} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 10, gap: 6 }}>
          {orig ? (<>
            <Text style={{ color: colors.text, fontWeight: "800", textAlign: "right" }}>{orig.profiles?.display_name || orig.profiles?.username || "ونس"}</Text>
            {!!orig.body && <Text style={{ color: colors.text, textAlign: "right" }}>{orig.body}</Text>}
            {!!orig.media_url && <PostMedia path={orig.media_url} type={orig.media_type} />}
          </>) : <Text style={{ color: colors.muted, textAlign: "right" }}>المنشور الأصلي مش متاح</Text>}
        </Pressable>
      )}
      {carousel && (
        <View style={{ borderRadius: 20, overflow: "hidden" }}>
          <PostCarousel
            items={mediaItems}
            cover={post.music?.vc ? publicMediaUrl(post.music.vc) : null}
            onOpenAt={(i) => { setCarouselIndex(i); setViewerOpen(true); }}
          />
        </View>
      )}
      {!carousel && !!post.media_url && (
        <View style={{ borderRadius: 20, overflow: "hidden" }}>
        <PostMedia
          path={(post.media_type ?? "").toLowerCase() === "video" && playback.url ? playback.url : post.media_url}
          type={post.media_type}
          cover={post.music?.vc ? publicMediaUrl(post.music.vc) : null}
          onCleanChange={setVideoClean}
          onPress={() => {
            if ((post.media_type ?? "").toLowerCase() === "image") setViewerOpen(true);
            else router.push({ pathname: "/post/[id]", params: { id: post.id } });
          }}
        />
        <FilterLayers filter={post.music?.filter} strength={post.music?.strength} uri={(post.media_type ?? "").toLowerCase() === "image" ? publicMediaUrl(post.media_url) : null} />
        </View>
      )}
      <ImageViewer
        visible={viewerOpen && !carousel}
        url={publicMediaUrl(post.media_url)}
        onClose={() => setViewerOpen(false)}
        onComments={() => {
          setViewerOpen(false);
          router.push({ pathname: "/post/[id]", params: { id: post.id } });
        }}
      />
      {carousel && (
        <PostCarouselViewer
          visible={viewerOpen}
          items={mediaItems}
          startIndex={carouselIndex}
          cover={post.music?.vc ? publicMediaUrl(post.music.vc) : null}
          onClose={() => setViewerOpen(false)}
        />
      )}
      <QuickVoiceComment visible={voiceOpen} postId={post.id} onClose={() => setVoiceOpen(false)} />
      {!!post.music?.ai && (
        <Text style={{ color: colors.goldText, fontSize: 11, textAlign: "right", paddingHorizontal: 4 }}>المحتوى ده اتعمل بالذكاء الاصطناعي</Text>
      )}
      {!!post.music?.title && <MusicChip music={post.music} />}

      {chips.length > 0 && (
        <View style={styles.chips}>
          {chips.map((c) => (
            <Pressable key={c.type} onPress={() => void showWho(c.type)} accessibilityRole="button" accessibilityLabel={`مين تفاعل بـ ${c.type}`} hitSlop={8}>
              <View style={[styles.chip, { flexDirection: "row", alignItems: "center", gap: 4 }]}>
                <ReactionIcon type={c.type} size={16} />
                <Text style={{ color: colors.text, fontSize: 12, fontFamily: "Cairo_600SemiBold" }}>{counts[c.type]}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      )}

      <Modal visible={qOpen} transparent animationType="fade" onRequestClose={() => pickQuality(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", padding: 24 }} onPress={() => pickQuality(null)}>
          <View style={{ backgroundColor: colors.surface, borderRadius: 24, padding: 16, gap: 8 }}>
            <Text style={{ color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 16, textAlign: "right" }}>جودة التنزيل</Text>
            {([["original", "الأصلية (من غير ضغط)"], ["2160", "4K — 2160p"], ["1440", "2K — 1440p"], ["1080", "Full HD — 1080p"], ["720", "HD — 720p"], ["480", "480p (أخف حجمًا)"]] as [Quality, string][]).map(([k, label]) => (
              <Pressable key={k} onPress={() => pickQuality(k)} style={{ minHeight: 46, borderRadius: 16, borderWidth: 1, borderColor: colors.border, justifyContent: "center", paddingHorizontal: 14 }}>
                <Text style={{ color: colors.text, textAlign: "right" }}>{label}</Text>
              </Pressable>
            ))}
            <Text style={{ color: colors.muted, fontSize: 12, textAlign: "right" }}>الجودة الأعلى من أصل الفيديو بتفضل على أصله.</Text>
          </View>
        </Pressable>
      </Modal>
      {endOn && (
        <View ref={endRef} collapsable={false} style={{ position: "absolute", left: -4000, top: 0, width: 1080, height: 1080, backgroundColor: "#0B0B10", alignItems: "center", justifyContent: "center", gap: 18 }}>
          <Image source={require("../assets/images/icon.png")} style={{ width: 220, height: 220, borderRadius: 48 }} />
          <Text style={{ color: "#F2C14E", fontSize: 88, fontFamily: "Cairo_700Bold" }}>WANAS · ونس</Text>
          {!!wmHandle && <Text style={{ color: "#fff", fontSize: 40, fontFamily: "Cairo_600SemiBold", opacity: 0.85 }}>{wmHandle}</Text>}
        </View>
      )}
      {badgeOn && (
        <View ref={badgeRef} collapsable={false} style={{ position: "absolute", left: -4000, top: 0, backgroundColor: "transparent", paddingHorizontal: 14, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Image source={require("../assets/images/icon.png")} style={{ width: 44, height: 44, borderRadius: 11 }} />
          <View>
            <Text style={{ color: "#fff", fontSize: 30, fontFamily: "Cairo_700Bold", textShadowColor: "rgba(0,0,0,0.8)", textShadowRadius: 6 }}>WANAS · ونس</Text>
            {!!wmHandle && <Text style={{ color: "#fff", fontSize: 18, opacity: 0.85, textShadowColor: "rgba(0,0,0,0.8)", textShadowRadius: 4 }}>{wmHandle}</Text>}
          </View>
        </View>
      )}
      {!!wmSrc && (
        <View ref={wmRef} collapsable={false} style={{ position: "absolute", left: -4000, top: 0, width: 1080, height: 1080 }}>
          <Image source={{ uri: wmSrc }} style={{ width: 1080, height: 1080 }} resizeMode="contain" onLoad={() => void onWmLoad()} onError={() => { wmDone.current?.(null); wmDone.current = null; setWmSrc(null); }} />
          <View style={{ position: "absolute", bottom: 24, right: 28, flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Image source={require("../assets/images/icon.png")} style={{ width: 40, height: 40, borderRadius: 10, opacity: 0.92 }} />
            <View>
              <Text style={{ color: "#fff", fontSize: 34, fontFamily: "Cairo_700Bold", textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 6 }}>WANAS · ونس</Text>
              {!!wmHandle && <Text style={{ color: "#fff", fontSize: 20, opacity: 0.85, textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 4 }}>{wmHandle}</Text>}
            </View>
          </View>
        </View>
      )}
      <WhoReactedSheet visible={whoOpen !== false} postId={post.id} initial={whoOpen || null} onClose={() => setWhoOpen(false)} />

      <View style={[styles.actions, videoClean && { display: "none" }]}>
        <Pressable
          ref={reactBtn}
          onPress={() => (mine ? void unreact() : void react("أحببته"))}
          onLongPress={() => {
            reactBtn.current?.measureInWindow((x, y, width, height) => {
              setAnchor({ x, y, width, height });
              setPickerOpen(true);
            });
          }}
          delayLongPress={280}
          hitSlop={8}
          style={styles.actionBtn}
          accessibilityRole="button"
          accessibilityLabel={mineMeta ? `تفاعلك: ${mineMeta.type}` : "تفاعل"}
          accessibilityHint="اضغط مطولًا لاختيار تفاعل"
        >
          {mineMeta ? (
            <ReactionIcon type={mineMeta.type} size={26} pop />
          ) : (
            <Ionicons name="heart-outline" size={22} color={colors.muted} />
          )}
          {total > 0 && !hideCounts && <Text style={[styles.actionCount, mine ? { color: mineMeta?.color ?? colors.goldText } : null]}>{total}</Text>}
        </Pressable>
        <Pressable onPress={() => router.push({ pathname: "/post/[id]", params: { id: post.id } })} onLongPress={() => setVoiceOpen(true)} hitSlop={8} style={styles.actionBtn} accessibilityLabel="التعليقات (ضغطة طويلة لتعليق صوتي)">
          <Ionicons name="chatbubble-outline" size={21} color={colors.muted} />
          {(post.comments_count ?? 0) > 0 && !hideCounts && <Text style={styles.actionCount}>{post.comments_count}</Text>}
        </Pressable>
        <View style={styles.actionBtn} accessibilityLabel="المشاهدات">
          <Ionicons name="eye-outline" size={21} color={colors.muted} />
          <Text style={styles.actionCount}>{hideCounts ? "" : fmtViews(post.views_count)}</Text>
        </View>
        <Pressable onPress={() => { if (notMine && !ownerAllowShare) { showSnack("صاحب المنشور مش مسمّح بالمشاركة"); return; } sharePost(); }} hitSlop={8} style={styles.actionBtn} accessibilityLabel="مشاركة المنشور">
          <Ionicons name="paper-plane-outline" size={21} color={colors.muted} />
        </Pressable>
        {hasCard && (
          <Pressable onPress={exportCard} hitSlop={8} style={styles.actionBtn} accessibilityLabel="تصدير البطاقة كصورة">
            <Ionicons name="image-outline" size={21} color={colors.muted} />
          </Pressable>
        )}
        {!!post.media_url && !(post.music?.dl === "me" && meId !== post.author_id) && !(theirKind === "clips" && notMine && !ownerAllowDl && !post.music?.dl) && (
          <Pressable onPress={downloadMedia} disabled={downloading} hitSlop={8} style={styles.actionBtn} accessibilityLabel="تنزيل ميديا المنشور">
            {downloading ? <ActivityIndicator size="small" color={colors.goldText} /> : <Ionicons name="download-outline" size={21} color={colors.muted} />}
          </Pressable>
        )}
        <View style={{ flex: 1 }} />
        {!!post.body && (
          <Pressable onPress={toggleTranslate} hitSlop={8} style={styles.translateChip} accessibilityLabel="ترجمة المنشور">
            {translating ? (
              <ActivityIndicator size="small" color={colors.goldText} />
            ) : (
              <>
                <Ionicons name="language-outline" size={14} color={colors.goldText} />
                <Text style={[styles.translateText, suggestTr && !translated && { fontWeight: "700" }]}>{translated ? "الأصل" : suggestTr ? "ترجمة" : "ترجمة"}</Text>
              </>
            )}
          </Pressable>
        )}
        <Pressable onPress={() => { if (notMine && !ownerAllowSave && !saved) { showSnack("صاحب المنشور مش مسمّح بالحفظ"); return; } void quickSave(); }} hitSlop={8} style={styles.actionBtn} accessibilityLabel="حفظ في المحفوظات">
          <Ionicons name={saved ? "bookmark" : "bookmark-outline"} size={24} color={colors.gold} />
        </Pressable>
      </View>

      <SoftBoundary name="ShareSheet"><ShareSheet visible={shareOpen} onClose={() => setShareOpen(false)} target={{ kind: "post", id: post.id, authorName: author?.display_name || author?.username, body: post.body, mediaUrl: post.media_url, mediaType: post.media_type }} /></SoftBoundary>
      <ReactionPicker visible={pickerOpen} onClose={() => setPickerOpen(false)} onSelect={react} anchor={anchor} current={mine as ReactionType | null} />
      <PostActionsSheet
        visible={menuOpen}
        post={{ id: post.id, author_id: post.author_id, body: post.body, allow_comments: (post as { allow_comments?: boolean | null }).allow_comments, music: post.music as Record<string, unknown> | null, media_url: post.media_url ?? null, media_type: post.media_type ?? null, media: (post as { media?: unknown }).media }}
        isMine={!!meId && meId === post.author_id}
        onClose={() => setMenuOpen(false)}
      />
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    card: { backgroundColor: colors.surface, borderRadius: 24, padding: 14, gap: 12, borderWidth: 1, borderColor: colors.border, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
    header: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
    nameRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
    authorName: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    time: { color: colors.muted, fontSize: 10, textAlign: "right" },
    body: { color: colors.text, fontSize: 16, textAlign: "right", lineHeight: 23 },
    translated: { flex: 1, color: colors.goldText, fontSize: 13.5, textAlign: "right", lineHeight: 21 },
    media: { color: colors.muted, fontSize: 11, textAlign: "right" },
    chips: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
    chip: { color: colors.text, backgroundColor: colors.surface3, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 3, fontSize: 11 },
    actions: { flexDirection: "row-reverse", flexWrap: "wrap", alignItems: "center", gap: 4, rowGap: 6, borderTopWidth: 0.5, borderTopColor: colors.border, paddingTop: 8 },
    actionBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 5, minHeight: 38, minWidth: 38, paddingHorizontal: 8, borderRadius: 19, justifyContent: "center", backgroundColor: colors.surface2 },
    actionEmoji: { fontSize: 21 },
    actionCount: { color: colors.muted, fontSize: 12, fontFamily: "Cairo_600SemiBold" },
    translateChip: { flexDirection: "row-reverse", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.surface3 },
    translateText: { color: colors.goldText, fontSize: 11 },
    remixRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: colors.surface2, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7 },
    remixText: { color: colors.goldText, fontSize: 12, flex: 1, textAlign: "right", fontFamily: "Cairo_600SemiBold" },
    translatedBox: { flexDirection: "row-reverse", gap: 6, alignItems: "flex-start", backgroundColor: colors.surface3, borderRadius: 14, padding: 10 },
    action: { color: colors.muted, fontSize: 12 },
    whoBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
    whoSheet: { maxHeight: "50%", backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16 },
    whoTitle: { color: colors.text, fontSize: 15, fontFamily: "Cairo_700Bold", textAlign: "center", marginBottom: 8 },
    whoName: { color: colors.text, fontSize: 14, paddingVertical: 10, textAlign: "right" },
    total: { color: colors.muted, fontSize: 10, textAlign: "right" },
  }),
);

export const PostCard = React.memo(PostCardImpl);
