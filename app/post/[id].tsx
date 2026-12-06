import { useMediaVersion } from "@/lib/media";
import { usePullRefresh } from "@/lib/pull-refresh";
import { linkify } from "@/components/link-text";
import { softDone } from "@/lib/soft-done";
import { areFriends } from "@/lib/social";
import { escapeLike } from "@/lib/dm-errors";
import { IText } from "@/components/app-icon";
import { useVideoGuard } from "@/lib/use-video-guard";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { KeyboardAvoid } from "@/components/keyboard-avoid";
import { Image } from "@/components/fast-image";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAudioRecorder, useAudioRecorderState, requestRecordingPermissionsAsync, RecordingPresets } from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import { SeeMoreText } from "@/components/see-more-text";
import { copyText } from "@/lib/copy-text";
import { ActionSheet, type SheetItem, type SheetSection } from "@/components/action-sheet";
import { translateText } from "@/lib/translate";
import { Share } from "react-native";
import { ScreenShell, Avatar, VerificationBadge } from "@/components/wanas-ui";
import { PostCard, type FeedPost } from "@/components/post-card";
import { StickerPicker } from "@/components/sticker-picker";
import { GifPicker } from "@/components/gif-picker";
import { VoiceNote } from "@/components/voice-note";
import { CommentImage, CommentVideo } from "@/components/comment-media";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { pickImage, pickVideo, publicMediaUrl, signedMediaUrl, type PickedMedia } from "@/lib/media";
import { uploadWithProgress } from "@/lib/upload";
import { sendGift } from "@/lib/social";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

import { friendlyError } from "@/lib/error-text";
type Comment = {
  id: string;
  post_id: string;
  parent_id: string | null;
  author_id: string;
  body: string | null;
  audio_path: string | null;
  sticker_url: string | null;
  image_url: string | null;
  video_url: string | null;
  gif_url: string | null;
  created_at: string;
  edited_at?: string | null;
  profiles?: { username: string; display_name: string | null; is_verified: boolean | null } | null;
  stickerSrc?: string | null;
};

type MentionUser = { id: string; username: string; display_name: string | null };

const GIFTS = [1, 5, 10, 25, 50, 100];

function VideoComment({ url }: { url: string }) {
  return <CommentVideo url={url} boxStyle={styles.commentVideoBox} />;
}

/**
 * المنشور وتعليقاته — صفحة التعليقات الكاملة:
 * نص · صوت بالمايك · ستيكر · صورة · فيديو · GIF · ردود متداخلة · منشن لأي مستخدم.
 * حقل الكتابة ملتصق بالكيبورد (KeyboardAvoid) وتعليقات صاحب المنشور
 * يتيمه من قائمة ⋯ بتقفل الكتابة فعلًا.
 */
export default function PostDetailScreen() {
  useMediaVersion();
  useThemeContext();
  const { id, comment: targetComment, reply: replyFlag } = useLocalSearchParams<{ id: string; comment?: string; reply?: string }>();
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const commentY = useRef<Record<string, number>>({});
  const didJump = useRef(false);
  const router = useRouter();
  const [post, setPost] = useState<(FeedPost & { allow_comments?: boolean | null }) | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [editing, setEditing] = useState<Comment | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [gifOpen, setGifOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [giftBusy, setGiftBusy] = useState<number | null>(null);
  const [gifts, setGifts] = useState<{ id: string; amount: number; note: string | null }[]>([]);
  const [recording, setRecording] = useState(false);
  const [mentions, setMentions] = useState<MentionUser[]>([]);
  const [pickedMedia, setPickedMedia] = useState<PickedMedia | null>(null);
  const scrollRef = useRef<ScrollView | null>(null);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder, 200);

  const load = useCallback(async () => {
    try {
      setError(null);
      if (!id) return;
      const { data: auth } = await supabase.auth.getUser();
      setMe(auth.user?.id ?? null);

      const { data: p, error: pe } = await supabase
        .from("posts")
        .select("id, author_id, body, media_type, media_url, media, music, created_at, likes_count, comments_count, views_count, allow_comments, audience, profiles!posts_author_id_fkey(username, display_name, is_verified, verification_tone)")
        .eq("id", id)
        .maybeSingle();
      if (pe) throw pe;
      setPost((p ?? null) as unknown as FeedPost);

      const { data: c, error: ce } = await supabase
        .from("comments")
        .select("id, post_id, parent_id, author_id, body, audio_path, sticker_url, image_url, video_url, gif_url, created_at, edited_at, pinned_at, profiles!comments_author_id_fkey(username, display_name, verification_tone, is_verified)")
        .eq("post_id", id)
        .order("created_at", { ascending: true })
        .limit(300);
      if (ce) throw ce;
      const rows = (c ?? []) as unknown as Comment[];
      setComments(
        await Promise.all(
          rows.map(async (row) => ({
            ...row,
            stickerSrc: row.sticker_url ? (row.sticker_url.startsWith("http") ? row.sticker_url : await signedMediaUrl(row.sticker_url, 3600)) : null,
          })),
        ),
      );

      const { data: g } = await supabase.from("gifts").select("id, amount, note").eq("post_id", id).limit(50);
      setGifts((g ?? []) as { id: string; amount: number; note: string | null }[]);
    } catch (e) {
      setError(friendlyError(e, "تعذّر تحميل المنشور"));
    } finally {
      setLoading(false);
    }
  }, [id]);
  const pull = usePullRefresh(() => load());

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  /** منشن: أول ما تكتب @ بنجيب مستخدمين حقيقيين من قاعدة البيانات. */
  useEffect(() => {
    const m = draft.match(/@([\p{L}\p{N}_]{0,20})$/u);
    if (!m) {
      const clear = setTimeout(() => setMentions([]), 0);
      return () => clearTimeout(clear);
    }
    const term = m[1];
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, username, display_name")
        .or(`username.ilike.${escapeLike(term)}%,display_name.ilike.${escapeLike(term)}%`)
        .limit(6);
      setMentions((data ?? []) as MentionUser[]);
    }, 250);
    return () => clearTimeout(t);
  }, [draft]);

  function insertMention(u: MentionUser) {
    setDraft((d) => d.replace(/@([\p{L}\p{N}_]{0,20})$/u, `@${u.username} `));
    setMentions([]);
  }

  async function saveMentionRows(commentId: string, text: string) {
    const handles = Array.from(text.matchAll(/@([A-Za-z0-9_]{3,30})/g)).map((m) => m[1]);
    if (!handles.length) return;
    const { data: users } = await supabase.from("profiles").select("id, username").in("username", Array.from(new Set(handles)));
    if (!users?.length) return;
    await supabase.from("comment_mentions").upsert(
      users.map((u) => ({ comment_id: commentId, mentioned_user_id: u.id as string })),
      { onConflict: "comment_id,mentioned_user_id" },
    );
    const uid = me;
    if (uid) {
      await supabase.from("notifications").insert(
        users
          .filter((u) => u.id !== uid)
          .map((u) => ({
            recipient_id: u.id,
            actor_id: uid,
            kind: "mention",
            payload: { post_id: id, comment_id: commentId, text: text.slice(0, 120) },
          })),
      );
    }
  }

  async function insertComment(payload: Partial<Comment>) {
    if (!me || !id) return;
    setSending(true);
    try {
      const { data: inserted, error: err } = await supabase
        .from("comments")
        .insert({ post_id: id, author_id: me, parent_id: replyTo?.id ?? null, ...payload })
        .select("id")
        .single();
      if (err) throw err;
      try { const fx = supabase.channel(`clip-fx-${id}`, { config: { broadcast: { self: false } } }); fx.subscribe((st) => { if (st === "SUBSCRIBED") { void fx.send({ type: "broadcast", event: "fx", payload: { kind: "comment" } }).then(() => supabase.removeChannel(fx)); } }); } catch { /* اختياري */ }
      if (inserted?.id && payload.body) await saveMentionRows(inserted.id as string, payload.body);
      setDraft("");
      setPickedMedia(null);
      setReplyTo(null);
      await load();
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 250);
    } catch (e) {
      { const pe = e as { message?: string; hint?: string }; Alert.alert("التعليق مش اتحفظ", pe?.message?.startsWith("comments_") && pe.hint ? pe.hint : friendlyError(e, "جرّب تاني")); }
    } finally {
      setSending(false);
    }
  }

  async function send() {
    const body = draft.trim();
    if (editing) {
      if (!body || sending) return;
      setSending(true);
      try {
        const editedAt = new Date().toISOString();
        const { error: err } = await supabase.from("comments").update({ body, edited_at: editedAt }).eq("id", editing.id);
        if (err) throw err;
        setComments((prev) => prev.map((x) => (x.id === editing.id ? { ...x, body, edited_at: editedAt } : x)));
        setEditing(null);
        setDraft("");
      } catch (e) {
        Alert.alert("التعديل مش تم", friendlyError(e, "جرّب تاني"));
      } finally {
        setSending(false);
      }
      return;
    }
    if ((!body && !pickedMedia) || sending) return;
    if (pickedMedia) {
      setSending(true);
      try {
        const path = await uploadWithProgress(me!, pickedMedia);
        const isVideo = pickedMedia.mime.startsWith("video");
        const isImage = pickedMedia.mime.startsWith("image");
        await insertComment({
          body: body || null,
          image_url: isImage ? path : null,
          video_url: isVideo ? path : null,
        });
      } catch (e) {
        Alert.alert("المرفق مش اتبعت", friendlyError(e, "جرّب تاني"));
      } finally {
        setSending(false);
      }
      return;
    }
    await insertComment({ body });
  }

  async function attach(kind: "image" | "video") {
    const picked = kind === "image" ? await pickImage() : await pickVideo();
    if (!picked) return;
    if (kind === "video" && picked.duration && picked.duration > 90) {
      Alert.alert("الفيديو طويل", "حد مقطع التعليق 90 ثانية.");
      return;
    }
    setPickedMedia(picked);
  }

  async function startRecording() {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("الميكروفون مقفول", "اسمح بالوصول للميكروفون عشان تبعت تعليق صوتي.");
      return;
    }
    await recorder.prepareToRecordAsync();
    recorder.record();
    setRecording(true);
  }

  async function stopRecording(sendIt: boolean) {
    await recorder.stop();
    setRecording(false);
    const uri = recorder.uri;
    if (!sendIt || !uri || !me) return;
    setSending(true);
    try {
      const path = await uploadWithProgress(me, { uri, name: `comment-${Date.now()}.m4a`, mime: "audio/mp4", kind: "audio" });
      await insertComment({ audio_path: path });
    } catch (e) {
      Alert.alert("التعليق الصوتي مش اتبعت", friendlyError(e, "جرّب تاني"));
    } finally {
      setSending(false);
    }
  }

  async function giveGift(amount: number) {
    if (!post || !me) return;
    setGiftBusy(amount);
    try {
      await sendGift({ senderId: me, recipientId: post.author_id, postId: post.id, amount, note: `هدية ونس على منشور` });
      setGiftOpen(false);
      Alert.alert("اتبعتت الهدية", `${amount} نقطة ونس وصلت لصاحب المنشور.`);
      await load();
    } catch (e) {
      Alert.alert("الهدية مش اتبعتت", friendlyError(e, "جرّب تاني"));
    } finally {
      setGiftBusy(null);
    }
  }

  const [menuC, setMenuC] = useState<Comment | null>(null);
  function manage(c: Comment) {
    setMenuC(c);
  }
  async function muteAuthor(c: Comment) {
    if (!me) return;
    const { error: err } = await supabase.from("muted_users").upsert({ muter_id: me, muted_user_id: c.author_id });
    if (err) return Alert.alert("مش تم", err.message);
    setHidden((h) => { const n = { ...h }; for (const x of comments) if (x.author_id === c.author_id) n[x.id] = true; return n; });
    softDone();
  }
  async function blockAuthor(c: Comment) {
    if (!me) return;
    const { error: err } = await supabase.from("blocks").insert({ blocker_id: me, blocked_id: c.author_id });
    if (err) return Alert.alert("مش تم", err.message);
    setHidden((h) => { const n = { ...h }; for (const x of comments) if (x.author_id === c.author_id) n[x.id] = true; return n; });
    softDone();
  }
  async function translateComment(c: Comment) {
    if (!c.body) return;
    const out = await translateText(c.body);
    Alert.alert("الترجمة", out ?? "مقدرناش نترجم دلوقتي، جرّب تاني.");
  }
  function commentSections(c: Comment): SheetSection[] {
    const mineC = c.author_id === me;
    const isOwner = !!post && post.author_id === me;
    const canEdit = mineC && !!c.body && !c.audio_path && !c.image_url && !c.video_url && !c.gif_url && !c.sticker_url;
    const link = `wanas://post/${id}?comment=${c.id}`;
    const go = (fn: () => void) => () => { setMenuC(null); setTimeout(fn, 120); };
    const liked = likes[c.id]?.mine;
    const react: SheetItem[] = [
      { key: "reply", label: "رد", icon: "arrow-undo-outline", onPress: go(() => setReplyTo(c)) },
      { key: "like", label: liked ? "شيل الإعجاب" : "إعجاب", icon: liked ? "heart" : "heart-outline", onPress: go(() => void toggleLike(c)) },
    ];
    const share: SheetItem[] = [
      ...(c.body ? [{ key: "copy", label: "نسخ النص", icon: "copy-outline" as const, onPress: go(() => void copyText(c.body)) }] : []),
      { key: "copylink", label: "نسخ رابط التعليق", icon: "link-outline", onPress: go(() => void copyText(link)) },
      { key: "share", label: "مشاركة رابط التعليق", icon: "share-social-outline", onPress: go(() => void Share.share({ message: link })) },
      ...(c.body ? [{ key: "translate", label: "ترجمة", icon: "language-outline" as const, onPress: go(() => void translateComment(c)) }] : []),
    ];
    const manageItems: SheetItem[] = [
      ...(canEdit ? [{ key: "edit", label: "تعديل", icon: "create-outline" as const, onPress: go(() => { setReplyTo(null); setEditing(c); setDraft(c.body ?? ""); }) }] : []),
      ...(isOwner && !c.parent_id
        ? [{
            key: "pin",
            label: pinnedId === c.id ? "إلغاء التثبيت" : "تثبيت التعليق",
            icon: "pin-outline" as const,
            onPress: go(async () => {
              const { error: err } = await supabase.rpc("pin_comment", { p_comment: c.id, p_pin: pinnedId !== c.id });
              if (err) return Alert.alert("مش تم", err.message);
              setComments((prev) => prev.map((x) => ({ ...x, pinned_at: x.id === c.id && pinnedId !== c.id ? new Date().toISOString() : null }) as Comment));
            }),
          }]
        : []),
      ...(mineC || isOwner ? [{ key: "del", label: "حذف التعليق", icon: "trash-outline" as const, danger: true, onPress: go(() => remove(c)) }] : []),
    ];
    const safety: SheetItem[] = mineC
      ? []
      : [
          { key: "hide", label: "إخفاء التعليق عندي", icon: "eye-off-outline", onPress: go(() => setHidden((h) => ({ ...h, [c.id]: true }))) },
          {
            key: "report",
            label: "إبلاغ",
            icon: "flag-outline",
            onPress: go(async () => {
              const { error: err } = await supabase.from("content_reports").insert({ reporter_id: me, reported_user_id: c.author_id, comment_id: c.id, post_id: id, reason: "other", kind: "comment", status: "open" });
              Alert.alert(err ? "مش تم" : "وصل بلاغك", err ? err.message : "هنراجع التعليق.");
            }),
          },
          { key: "mute", label: "كتم صاحب التعليق", icon: "volume-mute-outline", onPress: go(() => void muteAuthor(c)) },
          { key: "block", label: "حظر صاحب التعليق", icon: "ban-outline", danger: true, onPress: go(() => void blockAuthor(c)) },
        ];
    return [
      { key: "react", title: "تفاعل", items: react },
      { key: "share", title: "نسخ ومشاركة", items: share },
      { key: "manage", title: "إدارة", items: manageItems },
      { key: "safety", title: "الأمان", items: safety },
    ];
  }

  function remove(c: Comment) {
    Alert.alert("حذف التعليق", "متأكد؟", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "احذف",
        style: "destructive",
        onPress: async () => {
          const { error: err } = await supabase.from("comments").delete().eq("id", c.id);
          if (err) return Alert.alert("مش تم", err.message);
          setComments((prev) => prev.filter((x) => x.id !== c.id));
        },
      },
    ]);
  }

  const [friendOk, setFriendOk] = useState(true);
  const friendsOnly = (post?.music as { cm?: string } | null | undefined)?.cm === "friends";
  useEffect(() => {
    if (!friendsOnly || !me || !post || me === post.author_id) return setFriendOk(true);
    void areFriends(me, post.author_id).then(setFriendOk).catch(() => setFriendOk(false));
  }, [friendsOnly, me, post]);
  const locked = post?.allow_comments === false || (friendsOnly && !friendOk);
  const [likes, setLikes] = useState<Record<string, { n: number; mine: boolean }>>({});
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [sort, setSort] = useState<"new" | "top">("new");
  const loadLikes = useCallback(async () => {
    const ids = comments.map((c) => c.id);
    if (!ids.length) return;
    const { data } = await supabase.from("comment_reactions").select("comment_id, user_id").in("comment_id", ids);
    const next: Record<string, { n: number; mine: boolean }> = {};
    for (const r of (data ?? []) as { comment_id: string; user_id: string }[]) {
      const cur = next[r.comment_id] ?? { n: 0, mine: false };
      cur.n += 1;
      if (r.user_id === me) cur.mine = true;
      next[r.comment_id] = cur;
    }
    setLikes(next);
  }, [comments, me]);
  useEffect(() => {
    void loadLikes();
  }, [loadLikes]);

  /** تحديث حي: تعليق جديد أو تفاعل بيوصل على الشاشة من غير refresh. */
  const liveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // بننده الدوال من الـref عشان الـeffect مايتنفذش تاني كل render وبيعمل subscribe جديد
  const loadRef = useRef(load);
  const likesRef = useRef(loadLikes);
  useEffect(() => { loadRef.current = load; }, [load]);
  useEffect(() => { likesRef.current = loadLikes; }, [loadLikes]);
  useEffect(() => {
    if (!id) return;
    // اسم قناة فريد لكل mount: إعادة استخدام نفس الاسم بعد subscribe هي اللي كانت بتعمل الخطأ
    const tag = `${id}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const bump = () => {
      if (liveTimer.current) clearTimeout(liveTimer.current);
      liveTimer.current = setTimeout(() => { void loadRef.current(); }, 350);
    };
    const ch = supabase
      .channel(`post-live-${tag}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "comments", filter: `post_id=eq.${id}` }, bump)
      .on("postgres_changes", { event: "*", schema: "public", table: "post_reactions", filter: `post_id=eq.${id}` }, bump)
      .subscribe();
    const ch2 = supabase
      .channel(`post-live-reacts-${tag}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "comment_reactions" }, () => { void likesRef.current(); })
      .subscribe();
    return () => {
      if (liveTimer.current) clearTimeout(liveTimer.current);
      void supabase.removeChannel(ch);
      void supabase.removeChannel(ch2);
    };
  }, [id]);
  async function toggleLike(c: Comment) {
    if (!me) return;
    const cur = likes[c.id] ?? { n: 0, mine: false };
    setLikes((m) => ({ ...m, [c.id]: { n: Math.max(0, cur.n + (cur.mine ? -1 : 1)), mine: !cur.mine } }));
    const { error: err } = cur.mine
      ? await supabase.from("comment_reactions").delete().eq("comment_id", c.id).eq("user_id", me)
      : await supabase.from("comment_reactions").insert({ comment_id: c.id, user_id: me, type: "like" });
    if (err) {
      setLikes((m) => ({ ...m, [c.id]: cur }));
      Alert.alert("مش تم", err.message);
    }
  }
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  useEffect(() => {
    const p = comments.find((c) => (c as { pinned_at?: string | null }).pinned_at);
    setPinnedId(p?.id ?? null);
  }, [comments]);
  const roots = comments
    .filter((c) => !c.parent_id && !hidden[c.id])
    .sort((a, b) => {
      if (a.id === pinnedId) return -1;
      if (b.id === pinnedId) return 1;
      if (sort === "top") return (likes[b.id]?.n ?? 0) - (likes[a.id]?.n ?? 0) || +new Date(b.created_at) - +new Date(a.created_at);
      return +new Date(b.created_at) - +new Date(a.created_at);
    });
  const repliesOf = (parentId: string) => comments.filter((c) => c.parent_id === parentId);

  return (
    <ScreenShell keyboardManaged>
      <KeyboardAvoid style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 24}>
        <View style={styles.topBar}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)"))} hitSlop={12} accessibilityLabel="رجوع">
            <Ionicons name="arrow-forward" size={24} color={colors.text} />
          </Pressable>
          <Text style={styles.title}>المنشور والتعليقات</Text>
        </View>

        <ScrollView {...pull}
          ref={scrollRef}
          contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          {loading && <ActivityIndicator color={colors.goldText} />}
          {!!error && <Text style={styles.error}>{error}</Text>}
          {!post && !loading && !error && (
            <View style={{ alignItems: "center", gap: 10, paddingVertical: 40 }}>
              <Ionicons name="alert-circle-outline" size={44} color={colors.muted} />
              <Text style={styles.empty}>هذا المحتوى لم يعد متاحًا</Text>
              <Pressable onPress={() => router.back()} style={{ minHeight: 44, paddingHorizontal: 20, borderRadius: 999, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ color: colors.ink, fontWeight: "bold" }}>رجوع</Text>
              </Pressable>
            </View>
          )}
          {!!post && <PostCard post={post} />}

          {!!post && post.author_id !== me && (
            <Pressable style={styles.giftBtn} onPress={() => setGiftOpen(true)}>
              <IText style={styles.giftEmoji}>🎁</IText>
              <Text style={styles.giftText}>ابعت هدية نقاط ونس لصاحب المنشور</Text>
            </Pressable>
          )}
          {gifts.length > 0 && (
            <IText style={styles.giftsLine}>
              🎁 {gifts.length} هدية · {gifts.reduce((s, g) => s + Number(g.amount), 0)} نقطة ونس
            </IText>
          )}

          <View style={{ flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={styles.section}>التعليقات ({comments.length})</Text>
            <View style={{ flexDirection: "row-reverse", gap: 6 }}>
              {([["new", "الأحدث"], ["top", "الأكثر إعجابًا"]] as const).map(([k, label]) => (
                <Pressable key={k} onPress={() => setSort(k)} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: sort === k ? colors.gold : colors.surface3 }}>
                  <Text style={{ color: sort === k ? colors.ink : colors.text, fontSize: 11 }}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          {locked && <Text style={styles.locked}>صاحب المنشور قفل التعليقات.</Text>}
          {comments.length === 0 && !loading && <Text style={styles.empty}>مفيش تعليقات — كن أول واحد.</Text>}

          {roots.map((c) => (
            <View
              key={c.id}
              style={{ gap: 6 }}
              onLayout={(e) => {
                commentY.current[c.id] = e.nativeEvent.layout.y;
                for (const r of repliesOf(c.id)) commentY.current[r.id] = e.nativeEvent.layout.y;
                if (targetComment && !didJump.current && commentY.current[targetComment] !== undefined) {
                  didJump.current = true;
                  const y = commentY.current[targetComment];
                  setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - 90), animated: true }), 120);
                  setHighlightId(targetComment);
                  setTimeout(() => setHighlightId(null), 3000);
                  if (replyFlag === "1") {
                    const root = comments.find((x) => x.id === targetComment);
                    if (root) setReplyTo(roots.find((rt) => rt.id === root.id || rt.id === (root as { parent_id?: string | null }).parent_id) ?? root);
                  }
                }
              }}
            >
              <CommentRow
                c={c}
                highlight={highlightId === c.id}
                mine={me}
                onReply={() => setReplyTo(c)}
                onLongPress={() => manage(c)}
                liked={likes[c.id]}
                pinned={pinnedId === c.id}
                onLike={() => void toggleLike(c)}
                onAuthor={() => router.push({ pathname: "/user/[id]", params: { id: c.author_id } })}
              />
              {repliesOf(c.id).map((r) => (
                <View key={r.id} style={{ marginRight: 26 }}>
                  <CommentRow
                    c={r}
                    highlight={highlightId === r.id}
                    mine={me}
                    onReply={() => setReplyTo(c)}
                    onLongPress={() => manage(r)}
                    liked={likes[r.id]}
                    onLike={() => void toggleLike(r)}
                    onAuthor={() => router.push({ pathname: "/user/[id]", params: { id: r.author_id } })}
                  />
                </View>
              ))}
            </View>
          ))}
        </ScrollView>

        {!locked && (
          <View style={styles.composerWrap}>
            {!!editing && (
              <View style={styles.replyBar}>
                <Text style={styles.replyText} numberOfLines={1}>بتعدّل تعليقك</Text>
                <Pressable onPress={() => { setEditing(null); setDraft(""); }} hitSlop={8}>
                  <Ionicons name="close" size={16} color={colors.muted} />
                </Pressable>
              </View>
            )}
            {!!replyTo && (
              <View style={styles.replyBar}>
                <Text style={styles.replyText} numberOfLines={1}>
                  بترد على {replyTo.profiles?.display_name ?? replyTo.profiles?.username ?? "تعليق"}
                </Text>
                <Pressable onPress={() => setReplyTo(null)} hitSlop={8}>
                  <Ionicons name="close" size={16} color={colors.muted} />
                </Pressable>
              </View>
            )}
            {!!mentions.length && (
              <View style={styles.mentionBox}>
                {mentions.map((u) => (
                  <Pressable key={u.id} style={styles.mentionRow} onPress={() => insertMention(u)}>
                    <Avatar initial={(u.display_name ?? u.username)[0]} color={colors.surface3} size={24} userId={u.id} />
                    <Text style={styles.mentionName}>{u.display_name ?? u.username}</Text>
                    <Text style={styles.mentionHandle}>@{u.username}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            {!!pickedMedia && (
              <View style={styles.pickedRow}>
                {pickedMedia.mime.startsWith("image") ? (
                  <Image source={{ uri: pickedMedia.uri }} style={styles.pickedThumb} />
                ) : (
                  <Ionicons name="videocam" size={20} color={colors.goldText} />
                )}
                <Text style={styles.pickedName} numberOfLines={1}>{pickedMedia.name}</Text>
                <Pressable onPress={() => setPickedMedia(null)} hitSlop={8}>
                  <Ionicons name="close" size={16} color={colors.muted} />
                </Pressable>
              </View>
            )}
            {recording ? (
              <View style={styles.recordingBar}>
                <Text style={styles.recText}>بتسجل… {Math.floor((recState.durationMillis ?? 0) / 1000)} ث</Text>
                <Pressable style={styles.cancelRec} onPress={() => stopRecording(false)} accessibilityLabel="إلغاء التسجيل">
                  <Ionicons name="trash" size={16} color={colors.red} />
                </Pressable>
                <Pressable style={styles.send} onPress={() => stopRecording(true)} accessibilityLabel="ابعت الصوت">
                  <Ionicons name="send" size={18} color={colors.ink} />
                </Pressable>
              </View>
            ) : (
              <>
                <View style={styles.toolsRow}>
                  <Pressable style={styles.toolBtn} onPress={() => setStickerOpen(true)} accessibilityLabel="ستيكر">
                    <Ionicons name="happy-outline" size={20} color={colors.goldText} />
                    <Text style={styles.toolText}>ستيكر</Text>
                  </Pressable>
                  <Pressable style={styles.toolBtn} onPress={() => setGifOpen(true)} accessibilityLabel="GIF">
                    <Ionicons name="images-outline" size={20} color={colors.goldText} />
                    <Text style={styles.toolText}>GIF</Text>
                  </Pressable>
                  <Pressable style={styles.toolBtn} onPress={() => attach("image")} accessibilityLabel="صورة">
                    <Ionicons name="image-outline" size={20} color={colors.goldText} />
                    <Text style={styles.toolText}>صورة</Text>
                  </Pressable>
                  <Pressable style={styles.toolBtn} onPress={() => attach("video")} accessibilityLabel="فيديو">
                    <Ionicons name="videocam-outline" size={20} color={colors.goldText} />
                    <Text style={styles.toolText}>فيديو</Text>
                  </Pressable>
                  <Pressable style={styles.toolBtn} onPress={startRecording} accessibilityLabel="تعليق صوتي">
                    <Ionicons name="mic-outline" size={20} color={colors.goldText} />
                    <Text style={styles.toolText}>صوت</Text>
                  </Pressable>
                </View>
                <View style={styles.composer}>
                  <TextInput
                    style={styles.input}
                    placeholder="اكتب تعليقك… و @ لمنشن"
                    placeholderTextColor={colors.muted}
                    value={draft}
                    onChangeText={setDraft}
                    multiline
                    maxLength={1000}
                    textAlign="right"
                  />
                  <Pressable style={[styles.send, (!draft.trim() && !pickedMedia) || sending ? { opacity: 0.5 } : null]} onPress={send} disabled={sending} accessibilityLabel="إرسال">
                    {sending ? <ActivityIndicator color={colors.ink} size="small" /> : <Ionicons name="send" size={18} color={colors.ink} />}
                  </Pressable>
                </View>
              </>
            )}
          </View>
        )}
      </KeyboardAvoid>

      <StickerPicker
        visible={stickerOpen}
        onClose={() => setStickerOpen(false)}
        onPick={(s) => {
          setStickerOpen(false);
          void insertComment({ sticker_url: s.image_path });
        }}
      />
      <GifPicker visible={gifOpen} onClose={() => setGifOpen(false)} onPick={(url) => void insertComment({ gif_url: url })} />

      <Modal visible={giftOpen} transparent animationType="fade" onRequestClose={() => setGiftOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setGiftOpen(false)}>
          <View style={styles.giftSheet}>
            <Text style={styles.giftTitle}>اختار قيمة الهدية</Text>
            <View style={styles.giftGrid}>
              {GIFTS.map((g) => (
                <Pressable key={g} style={styles.giftCell} onPress={() => giveGift(g)} disabled={giftBusy !== null}>
                  {giftBusy === g ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.giftCellText}>{g}</Text>}
                </Pressable>
              ))}
            </View>
            <Text style={styles.giftHint}>1 نقطة = 0.05 جنيه تتحسب لصاحب المنشور فورًا في نظام الربح.</Text>
          </View>
        </Pressable>
      </Modal>
      <ActionSheet
        visible={!!menuC}
        onClose={() => setMenuC(null)}
        title="التعليق"
        subtitle={menuC ? (menuC.profiles?.display_name ?? menuC.profiles?.username ?? null) : null}
        sections={menuC ? commentSections(menuC) : []}
      />
    </ScreenShell>
  );
}

function CommentRow({
  c,
  onReply,
  onLongPress,
  onAuthor,
  highlight,
  liked,
  pinned,
  onLike,
}: {
  liked?: { n: number; mine: boolean };
  pinned?: boolean;
  onLike?: () => void;
  highlight?: boolean;
  c: Comment;
  mine: string | null;
  onReply: () => void;
  onLongPress: () => void;
  onAuthor: () => void;
}) {
  const imageUrl = c.image_url ? publicMediaUrl(c.image_url) : null;
  const videoUrl = c.video_url ? publicMediaUrl(c.video_url) : null;
  return (
    <Pressable style={[styles.comment, highlight && { borderColor: colors.goldText, backgroundColor: colors.goldSoft }]} onLongPress={onLongPress}>
      <Pressable onPress={onAuthor} hitSlop={6}>
        <Avatar initial={(c.profiles?.display_name ?? c.profiles?.username ?? "و")[0]} color={colors.surface3} size={34} userId={c.author_id} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <View style={styles.commentCard}>
        <View style={styles.nameRow}>
          <Text style={styles.author} onPress={onAuthor}>
            {c.profiles?.display_name ?? c.profiles?.username ?? "مستخدم"}
          </Text>
          {c.profiles?.is_verified && <VerificationBadge tone={((c.profiles as { verification_tone?: string } | null)?.verification_tone as "yellow") ?? "yellow"} small />}
          <Text style={styles.time}>{new Date(c.created_at).toLocaleString("ar-EG-u-nu-latn")}{c.edited_at ? " · تم التعديل" : ""}</Text>
        </View>
        {!!c.body && <MentionText text={c.body} onLongPress={onLongPress} />}
        {!!c.stickerSrc && <Image source={{ uri: c.stickerSrc }} style={styles.sticker} resizeMode="contain" />}
        {!!imageUrl && <CommentImage url={imageUrl} style={styles.commentImage} />}
        {!!videoUrl && <VideoComment url={videoUrl} />}
        {!!c.gif_url && (
          <View>
            <Image source={{ uri: c.gif_url }} style={styles.commentGif} resizeMode="cover" />
            <View style={{ position: "absolute", top: 16, left: 8, backgroundColor: "rgba(20,60,55,0.85)", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 }}>
              <Text style={{ color: "#fff", fontSize: 12, fontFamily: "Cairo_700Bold" }}>GIF</Text>
            </View>
          </View>
        )}
        {!!c.audio_path && (
          <View style={{ marginTop: 6 }}>
            <VoiceNote path={c.audio_path} label="تعليق صوتي" />
          </View>
        )}
        </View>
        <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 16, marginTop: 6, paddingHorizontal: 6 }}>
          <Pressable onPress={onReply} hitSlop={6}>
            <Text style={styles.replyAction}>رد</Text>
          </Pressable>
          <Pressable onPress={onLike} hitSlop={8} style={{ flexDirection: "row-reverse", alignItems: "center", gap: 4 }} accessibilityLabel="إعجاب بالتعليق">
            <Ionicons name={liked?.mine ? "heart" : "heart-outline"} size={15} color={liked?.mine ? colors.red : colors.muted} />
            {!!liked?.n && <Text style={{ color: colors.muted, fontSize: 11 }}>{liked.n}</Text>}
          </Pressable>
          {pinned && (
            <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 3 }}>
              <Ionicons name="pin" size={12} color={colors.goldText} />
              <Text style={{ color: colors.goldText, fontSize: 10 }}>مثبّت</Text>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}

/** بيعرض @الاسم بلون ذهبي ويدوس عليه يفتح الملف الشخصي. */
function MentionText({ text, onLongPress }: { text: string; onLongPress?: () => void }) {
  const router = useRouter();
  const parts = text.split(/(@[A-Za-z0-9_]{3,30})/g); // الروابط داخل الأجزاء العادية
  return (
    <SeeMoreText text={text} style={styles.body} onLongPress={onLongPress}>
      {parts.map((part, i) =>
        /^@[A-Za-z0-9_]{3,30}$/.test(part) ? (
          <Text
            key={`${part}-${i}`}
            style={styles.mention}
            onPress={async () => {
              const { data } = await supabase.from("profiles").select("id").eq("username", part.slice(1)).maybeSingle();
              if (data?.id) router.push({ pathname: "/user/[id]", params: { id: data.id as string } });
            }}
          >
            {part}
          </Text>
        ) : (
          <Text key={`t-${i}`}>{linkify(part)}</Text>
        ),
      )}
    </SeeMoreText>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 19, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    section: { color: colors.muted, fontSize: 12, textAlign: "right" },
    locked: { color: colors.muted, fontSize: 12, textAlign: "center" },
    comment: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 10, paddingVertical: 4 },
    commentCard: { backgroundColor: colors.surface, borderRadius: 22, padding: 14, borderWidth: 1, borderColor: colors.border },
    nameRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6, flexWrap: "wrap" },
    author: { color: colors.text, fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    time: { color: colors.muted, fontSize: 9.5 },
    body: { color: colors.text, fontSize: 13.5, textAlign: "right", marginTop: 3, lineHeight: 20 },
    mention: { color: colors.goldText, fontFamily: "Cairo_700Bold" },
    sticker: { width: 96, height: 96, marginTop: 6, alignSelf: "flex-end" },
    commentImage: { width: "100%", height: 180, borderRadius: 16, marginTop: 8 },
    commentGif: { width: "100%", height: 150, borderRadius: 16, marginTop: 8 },
    commentVideoBox: { width: "100%", aspectRatio: 16 / 10, borderRadius: 12, overflow: "hidden", marginTop: 6, backgroundColor: "#000" },
    commentVideo: { width: "100%", height: "100%" },
    replyAction: { color: colors.goldText, fontSize: 11 },
    empty: { color: colors.muted, fontSize: 12, textAlign: "center" },
    error: { color: colors.red, fontSize: 12, textAlign: "center" },
    composerWrap: { borderTopWidth: 0.5, borderTopColor: colors.border, backgroundColor: colors.background },
    toolsRow: { flexDirection: "row-reverse", gap: 6, paddingHorizontal: 10, paddingTop: 8, flexWrap: "wrap" },
    toolBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: colors.surface, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6, borderWidth: 1, borderColor: colors.border },
    toolText: { color: colors.text, fontSize: 11 },
    composer: { flexDirection: "row-reverse", alignItems: "flex-end", gap: 6, padding: 10 },
    input: { flex: 1, backgroundColor: colors.surface, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, color: colors.text, fontSize: 14, maxHeight: 110, textAlign: "right", borderWidth: 1, borderColor: colors.border },
    send: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    replyBar: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingTop: 8 },
    replyText: { color: colors.muted, fontSize: 11.5, flex: 1, textAlign: "right" },
    mentionBox: { backgroundColor: colors.surface, marginHorizontal: 10, borderRadius: 20, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
    mentionRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 8 },
    mentionName: { color: colors.text, fontSize: 12.5, flex: 1, textAlign: "right" },
    mentionHandle: { color: colors.muted, fontSize: 11 },
    pickedRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginHorizontal: 10, marginTop: 8, padding: 8, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    pickedThumb: { width: 36, height: 36, borderRadius: 8 },
    pickedName: { color: colors.text, fontSize: 11.5, flex: 1, textAlign: "right" },
    recordingBar: { flexDirection: "row-reverse", alignItems: "center", gap: 10, padding: 12 },
    recText: { color: colors.red, fontSize: 13, flex: 1, textAlign: "right" },
    cancelRec: { padding: 10 },
    giftBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 8, backgroundColor: colors.goldSoft, borderRadius: 999, padding: 12, borderWidth: 1, borderColor: colors.gold },
    giftEmoji: { fontSize: 18 },
    giftText: { color: colors.goldText, fontSize: 12.5, flex: 1, textAlign: "right" },
    giftsLine: { color: colors.muted, fontSize: 11, textAlign: "right" },
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center", padding: 24 },
    giftSheet: { backgroundColor: colors.background, borderRadius: 22, padding: 18, gap: 12, width: "100%" },
    giftTitle: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    giftGrid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    giftCell: { width: 60, height: 52, borderRadius: 14, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    giftCellText: { color: colors.ink, fontSize: 15, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    giftHint: { color: colors.muted, fontSize: 10.5, textAlign: "right" },
  }),
);
