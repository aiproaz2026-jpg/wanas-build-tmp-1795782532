import { useMediaVersion } from "@/lib/media";
import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Image } from "@/components/fast-image";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import * as VideoThumbnails from "expo-video-thumbnails";
import { VideoOptions } from "@/components/video-options";
import { setMediaPrefs, useMediaPrefs } from "@/lib/media-prefs";
import { Pressable } from "@/components/sound-pressable";
import { SoftBoundary } from "@/components/soft-boundary";
import { RemixSheet } from "@/components/remix-sheet";
import { ShareSheet } from "@/components/share-sheet";
import { colors, type ReactionType } from "@/constants/wanas";
import { ReactionPicker, type Anchor } from "@/components/ReactionPicker";
import { ReactionIcon } from "@/components/reaction-icon";
import { playReactionSound } from "@/lib/reactions";
import { showSnack } from "@/lib/dialog";
import { supabase } from "@/lib/supabase";
import { publicMediaUrl } from "@/lib/media";
import { themedStyles } from "@/lib/theme-runtime";

export type FeedVideo = {
  id: string;
  author_id?: string | null;
  body: string;
  media_url: string | null;
  music?: { vc?: string } | null;
  created_at: string;
  likes_count: number | null;
  views_count?: number | null;
  comments_count?: number | null;
  profiles?: { username: string | null; display_name: string | null; avatar_url: string | null } | null;
};

const posterCache = new Map<string, string>();

/** صورة غلاف الفيديو: الغلاف المخزّن (music.vc) أو لقطة حقيقية من جوه الفيديو. */
function usePoster(post: FeedVideo, videoUrl: string | null) {
  const stored = post.music?.vc ? publicMediaUrl(post.music.vc) : null;
  const [uri, setUri] = useState<string | null>(stored ?? posterCache.get(post.id) ?? null);
  useEffect(() => {
    if (stored || uri || !videoUrl) return;
    let alive = true;
    void (async () => {
      for (const t of [1000, 300, 0]) {
        try {
          const r = await VideoThumbnails.getThumbnailAsync(videoUrl, { time: t, quality: 0.6 });
          if (!alive) return;
          posterCache.set(post.id, r.uri);
          setUri(r.uri);
          return;
        } catch { /* جرّب لقطة تانية */ }
      }
    })();
    return () => { alive = false; };
  }, [stored, uri, videoUrl, post.id]);
  return uri;
}

const fmtN = (n: number | null | undefined) => { const v = n ?? 0; return v >= 1000 ? (v / 1000).toFixed(1) + "K" : String(v); };

type ActProps = { icon: keyof typeof Ionicons.glyphMap; label?: string; onPress: () => void; onLongPress?: () => void; on?: boolean; a11y: string; tint?: string };
const Act = memo(function Act({ icon, label, onPress, onLongPress, on, a11y, tint }: ActProps) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} hitSlop={6} style={styles.act} accessibilityRole="button" accessibilityLabel={a11y}>
      <Ionicons name={icon} size={22} color={on ? (tint ?? colors.goldText) : colors.text} />
      {!!label && <Text style={styles.actTx}>{label}</Text>}
    </Pressable>
  );
});

/**
 * كارت فيديو في الفيد: صاحب الفيديو، الغلاف، العنوان، وصف التفاعل تحته (إعجاب/تفاعلات، تعليق، ريميكس، حفظ، مشاركة).
 * حالة التفاعل (mine/saved) بتيجي مجمّعة من الشاشة بدل استعلامين لكل كارت، والشيتات بتتركّب بس لما تتفتح.
 */
export const VideoFeedCard = memo(function VideoFeedCard({ post, onOpen, mine = null, saved: savedProp = false }: { post: FeedVideo; onOpen: () => void; mine?: string | null; saved?: boolean }) {
  useMediaVersion();
  const router = useRouter();
  const videoUrl = publicMediaUrl(post.media_url);
  const poster = usePoster(post, videoUrl);
  const [myR, setMyR] = useState<string | null>(mine);
  const [likes, setLikes] = useState(post.likes_count ?? 0);
  const [saved, setSaved] = useState(savedProp);
  const [remixOpen, setRemixOpen] = useState(false);
  const [optsOpen, setOptsOpen] = useState(false);
  const [optSpeed, setOptSpeed] = useState(1);
  const [optLoop, setOptLoop] = useState(false);
  const [optSaver, setOptSaver] = useState(false);
  const [optSleep, setOptSleep] = useState(0);
  const prefs = useMediaPrefs();
  const [shareOpen, setShareOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor>(null);
  const likeRef = useRef<View>(null);
  const name = post.profiles?.display_name ?? post.profiles?.username ?? "ونس";
  const avatar = publicMediaUrl(post.profiles?.avatar_url ?? null);

  useEffect(() => { setMyR(mine); }, [mine]);
  useEffect(() => { setSaved(savedProp); }, [savedProp]);
  useEffect(() => { setLikes(post.likes_count ?? 0); }, [post.likes_count]);

  const setReaction = useCallback(async (type: ReactionType | null) => {
    if (type === null) setPickerOpen(false); // الشريط بيقفل نفسه بعد حركة التفاعل
    const was = myR;
    if (was === type) return;
    setMyR(type);
    setLikes((n) => Math.max(0, n + (type && !was ? 1 : !type && was ? -1 : 0)));
    if (type) playReactionSound(type);
    const rollback = () => { setMyR(was); setLikes((n) => Math.max(0, n + (type && !was ? -1 : !type && was ? 1 : 0))); };
    try {
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (!uid) throw new Error("no session");
      const q = type === null
        ? await supabase.from("post_reactions").delete().eq("post_id", post.id).eq("user_id", uid)
        : await supabase.from("post_reactions").upsert({ post_id: post.id, user_id: uid, reaction: type }, { onConflict: "post_id,user_id" });
      if (q.error) throw q.error;
    } catch {
      rollback();
      showSnack("تعذّر حفظ التفاعل، جرّب تاني");
    }
  }, [myR, post.id]);

  const toggleSave = useCallback(async () => {
    const was = saved;
    setSaved(!was);
    try {
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (!uid) throw new Error("no session");
      const q = was
        ? await supabase.from("saves").delete().eq("user_id", uid).eq("post_id", post.id)
        : await supabase.from("saves").upsert({ user_id: uid, post_id: post.id });
      if (q.error) throw q.error;
      showSnack(was ? "اتشال من المحفوظات" : "اتحفظ");
    } catch {
      setSaved(was);
      showSnack("تعذّر الحفظ، جرّب تاني");
    }
  }, [saved, post.id]);

  const openPicker = useCallback(() => {
    likeRef.current?.measureInWindow((x, y, width, height) => { setAnchor({ x, y, width, height }); setPickerOpen(true); });
  }, []);
  const openComments = useCallback(() => router.push({ pathname: "/post/[id]", params: { id: post.id } }), [router, post.id]);
  const openAuthor = useCallback(() => { if (post.author_id) router.push({ pathname: "/user/[id]", params: { id: post.author_id } } as never); }, [router, post.author_id]);

  return (
    <View style={styles.card}>
      <Pressable onPress={openAuthor} disabled={!post.author_id} style={styles.authorRow} accessibilityRole="button" accessibilityLabel={name}>
        <View style={styles.av}>
          {avatar ? <Image source={{ uri: avatar }} style={StyleSheet.absoluteFill} /> : <Text style={styles.avTx}>{name.slice(0, 1)}</Text>}
        </View>
        <Text numberOfLines={1} style={styles.author}>{name}</Text>
      </Pressable>
      <Pressable onPress={onOpen} style={styles.posterBox} accessibilityRole="button" accessibilityLabel={`تشغيل: ${post.body || "فيديو"}`}>
        {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <ActivityIndicator color={colors.goldText} />}
        <View style={styles.shade} />
        <View style={styles.play}><Ionicons name="play" size={26} color="#fff" style={{ marginLeft: 3 }} /></View>
      </Pressable>
      {!!post.body && <Text numberOfLines={2} style={styles.title}>{post.body}</Text>}
      <View style={styles.row}>
        <View ref={likeRef} collapsable={false}>
          {myR && myR !== "أحببته" ? (
            <Pressable onPress={() => void setReaction(null)} onLongPress={openPicker} hitSlop={6} style={styles.act} accessibilityRole="button" accessibilityLabel="إلغاء التفاعل">
              <ReactionIcon type={myR} size={24} />
              <Text style={styles.actTx}>{fmtN(likes)}</Text>
            </Pressable>
          ) : (
            <Act icon={myR ? "heart" : "heart-outline"} on={!!myR} tint={colors.red} label={fmtN(likes)} onPress={() => void setReaction(myR ? null : "أحببته")} onLongPress={openPicker} a11y="إعجاب (اضغط مطوّلاً لباقي التفاعلات)" />
          )}
        </View>
        <Act icon="chatbubble-outline" label={fmtN(post.comments_count)} onPress={openComments} a11y="التعليقات" />
        <View style={styles.act} accessibilityLabel="المشاهدات"><Ionicons name="eye-outline" size={22} color={colors.text} /><Text style={styles.actTx}>{fmtN(post.views_count)}</Text></View>
        <Act icon="swap-horizontal" onPress={() => setRemixOpen(true)} a11y="ريميكس" />
        <Act icon={saved ? "bookmark" : "bookmark-outline"} on={saved} onPress={() => void toggleSave()} a11y="حفظ" />
        <Act icon="ellipsis-horizontal" onPress={() => setOptsOpen(true)} a11y="إعدادات الفيديو" />
      </View>
      {pickerOpen && <ReactionPicker visible onClose={() => setPickerOpen(false)} onSelect={(t) => void setReaction(t)} anchor={anchor} current={myR as ReactionType | null} />}
      {remixOpen && <SoftBoundary name="FeedRemix"><RemixSheet visible postId={post.id} authorName={name} title={post.body} onClose={() => setRemixOpen(false)} /></SoftBoundary>}
      {optsOpen && <SoftBoundary name="FeedOpts"><VideoOptions visible postId={post.id} mediaUrl={post.media_url} authorId={post.author_id} onClose={() => setOptsOpen(false)} ctl={{ speed: optSpeed, setSpeed: setOptSpeed, loop: optLoop, setLoop: setOptLoop, dataSaver: optSaver, setDataSaver: setOptSaver, sleepMin: optSleep, setSleepMin: setOptSleep, autoNext: prefs.autoNext, setAutoNext: (v: boolean) => void setMediaPrefs({ autoNext: v }), purity: false, setPurity: () => undefined, onNotInterested: () => setOptsOpen(false), onClose: () => setOptsOpen(false) }} /></SoftBoundary>}
      {shareOpen && <SoftBoundary name="FeedShare"><ShareSheet visible target={{ kind: "post", id: post.id, authorName: name, body: post.body, mediaUrl: post.media_url, mediaType: "video" }} onClose={() => setShareOpen(false)} /></SoftBoundary>}
    </View>
  );
});

const styles = themedStyles(() =>
  StyleSheet.create({
    card: { backgroundColor: colors.surface, borderRadius: 22, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    posterBox: { aspectRatio: 16 / 9, backgroundColor: "#0b0b10", alignItems: "center", justifyContent: "center" },
    shade: { position: "absolute", left: 0, right: 0, bottom: 0, height: "35%", backgroundColor: "rgba(0,0,0,0.25)" },
    play: { width: 58, height: 58, borderRadius: 29, backgroundColor: "rgba(0,0,0,0.42)", borderWidth: 1.5, borderColor: "rgba(255,255,255,0.7)", alignItems: "center", justifyContent: "center" },
    authorRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56 },
    av: { width: 36, height: 36, borderRadius: 18, overflow: "hidden", backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: colors.gold },
    avTx: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 14 },
    title: { color: colors.text, fontSize: 14.5, lineHeight: 22, fontFamily: "Cairo_700Bold", textAlign: "right", paddingHorizontal: 14, paddingTop: 10 },
    author: { flex: 1, color: colors.text, fontSize: 13.5, fontFamily: "Cairo_700Bold", textAlign: "right" },
    row: { flexDirection: "row-reverse", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, marginTop: 8 },
    act: { alignItems: "center", justifyContent: "center", gap: 2, minWidth: 54, minHeight: 44 },
    actTx: { color: colors.muted, fontSize: 11, fontFamily: "Cairo_600SemiBold" },
  }),
);
