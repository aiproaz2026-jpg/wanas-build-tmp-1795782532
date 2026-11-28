import { SoftBoundary } from "@/components/soft-boundary";
import React, { useEffect, useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import * as Sharing from "expo-sharing";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { downloadPostMedia } from "@/lib/download";
import { pickImage } from "@/lib/media";
import { uploadWithProgress } from "@/lib/upload";
import { copyText as copyToClipboard } from "@/lib/copy-text";
import { wanasWebLink } from "@/lib/links";
import { errorMessage } from "@/lib/errors";
import { processVideo } from "@/lib/video-process";
import { RemixSheet } from "@/components/remix-sheet";
import { remixStatus, requestRemix, type RemixStatus } from "@/lib/remix";
import { ActionSheet, type SheetSection } from "@/components/action-sheet";
import { PostActionsSheet } from "@/components/post-actions";
import { ShareSheet } from "@/components/share-sheet";
import { useWanasMark } from "@/components/watermark-card";
import { setMediaPrefs, useMediaPrefs } from "@/lib/media-prefs";
import { QUALITY_OPTIONS, type QualityChoice } from "@/lib/video-renditions";
import { themedStyles } from "@/lib/theme-runtime";
import { useRouter } from "expo-router";

export type PlayerCtl = {
  speed: number; setSpeed: (n: number) => void;
  loop: boolean; setLoop: (b: boolean) => void;
  dataSaver: boolean; setDataSaver: (b: boolean) => void;
  sleepMin: number; setSleepMin: (n: number) => void;
  autoNext: boolean; setAutoNext: (b: boolean) => void; hasNext?: boolean;
  purity: () => void;
  onNotInterested: () => void;
  onClose: () => void;
};
type Post = { id: string; author_id: string; body: string | null; allow_comments: boolean | null; media_url: string | null; media_type: string | null; likes_count: number | null; comments_count: number | null; music: Record<string, unknown> | null; profiles?: { display_name: string | null; username: string | null } | null };

const REMIX_LABEL: Record<RemixStatus, string> = {
  self: "ده فيديوك",
  none: "ابعت طلب لصاحب الفيديو",
  pending: "طلبك مستني موافقته",
  approved: "موافق — اعمل ريميكس دلوقتي",
  declined: "صاحب الفيديو رفض",
  disabled: "صاحب الفيديو قافل الريميكس",
  blocked: "مش متاح",
  missing: "الفيديو مش متاح",
  anon: "سجّل دخولك الأول",
};

/** «خيارات الفيديو» — نفس شيت المنشور الموحّد: تشغيل، مشاركة وحفظ، ريميكس، وتحكّم صاحب الفيديو. */
export function VideoOptions({ visible, postId, ctl, onClose }: { visible: boolean; postId?: string; ctl: PlayerCtl; onClose: () => void }) {
  const router = useRouter();
  const [post, setPost] = useState<Post | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [postOpen, setPostOpen] = useState(false);
  const [ins, setIns] = useState<{ views: number; reach: number; reactions: number; comments: number; shares: number; saves: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [remix, setRemix] = useState<RemixStatus>("none");
  const [wmOn, setWmOn] = useState(true);
  const [remixOpen, setRemixOpen] = useState(false);
  const [commentsOn, setCommentsOn] = useState(true);
  const mark = useWanasMark(post?.profiles?.username ?? null);
  const prefs = useMediaPrefs();
  // النسخ المضغوطة بتتخزن في music.rd وقت الرفع؛ الفيديوهات القديمة مفيهاش نسخ
  const rd = ((post?.music ?? {}) as { rd?: { "720"?: string; "480"?: string } }).rd;
  const hasRd = !!(rd?.["720"] || rd?.["480"]);

  useEffect(() => {
    if (!visible || !postId) return;
    void (async () => {
      const uid = (await supabase.auth.getUser()).data.user?.id ?? null;
      setMe(uid);
      const { data } = await supabase
        .from("posts")
        .select("id, author_id, body, allow_comments, media_url, media_type, likes_count, comments_count, music, profiles!posts_author_id_fkey(display_name, username)")
        .eq("id", postId)
        .maybeSingle();
      const p = (data as unknown as Post) ?? null;
      setPost(p);
      setCommentsOn(!!p?.allow_comments);
      setWmOn(((p?.music ?? {}) as { wm?: number }).wm !== 0);
      if (p && p.author_id === uid) {
        const { data: i } = await supabase.rpc("get_post_insights", { p_post: postId });
        if (i) setIns(i as typeof ins);
      } else if (uid) {
        const st = await remixStatus(postId);
        setRemix(st.status);
      }
      if (uid) {
        const { data: s } = await supabase.from("saves").select("post_id").eq("user_id", uid).eq("post_id", postId).maybeSingle();
        setSaved(!!s);
      }
    })();
  }, [visible, postId]);

  const mine = !!post && me === post.author_id;
  const link = postId ? wanasWebLink(`/post/${postId}`) : "";
  const handle = post?.profiles?.username ?? null;

  async function toggleSave() {
    if (!me || !postId) return;
    setBusy("save");
    const { error } = saved ? await supabase.from("saves").delete().eq("user_id", me).eq("post_id", postId) : await supabase.from("saves").upsert({ user_id: me, post_id: postId });
    setBusy(null);
    if (error) Alert.alert("الحفظ فشل", errorMessage(error));
    else {
      setSaved(!saved);
      Alert.alert(saved ? "اتشالت من المحفوظات" : "اتحفظ", saved ? "" : "الفيديو في محفوظاتك.");
    }
  }

  async function download() {
    if (!postId || !post?.media_url) {
      Alert.alert("مفيش ملف", "الفيديو مش متاح للتنزيل.");
      return;
    }
    setBusy("download");
    try {
      const r = await downloadPostMedia(postId, post.media_url, `wanas-${postId}.mp4`);
      if (!r.ok || !r.uri) throw new Error(r.message ?? "التنزيل مش متاح");
      let finalUri = r.uri;
      // علامة ونس + بطاقة نهاية لصاحب الفيديو (افتراضيًا مفتوحة، والملاك يقدروا يقفلوها)
      if (!mine && wmOn) {
        const [badge, end] = [await mark.makeBadge(), await mark.makeEndCard()];
        const processed = await processVideo(finalUri, { quality: "original", badgePng: badge, endCardPng: end });
        if (processed) finalUri = processed;
      }
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(finalUri, { mimeType: "video/mp4" });
      else Alert.alert("اتنزّل", "الفيديو اتحفظ على الجهاز.");
    } catch (e) {
      Alert.alert("التحميل فشل", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function changeCover() {
    if (!postId || !me) return;
    const img = await pickImage();
    if (!img) return;
    setBusy("cover");
    try {
      const path = await uploadWithProgress(me, img, () => undefined);
      const { error } = await supabase.rpc("patch_post_music", { p_post: postId, p_patch: { vc: path } });
      if (error) throw error;
      Alert.alert("اتغيّر الغلاف", "الغلاف الجديد هيظهر في الأخبار.");
    } catch (e) {
      Alert.alert("تغيير الغلاف فشل", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function toggleWatermark(next: boolean) {
    if (!postId) return;
    setWmOn(next);
    const { error } = await supabase.rpc("patch_post_music", { p_post: postId, p_patch: { wm: next ? 1 : 0 } as never });
    if (error) {
      setWmOn(!next);
      Alert.alert("مش تم", errorMessage(error));
    }
  }

  async function hideAuthor() {
    if (!me || !post) return;
    const { error } = await supabase.from("muted_users").upsert({ muter_id: me, muted_user_id: post.author_id });
    if (error) Alert.alert("فشل", errorMessage(error));
    else {
      Alert.alert("ارتحت", "مش هتشوف فيديوهات صاحب الفيديو ده تاني.");
      ctl.onNotInterested();
    }
  }

  async function notInterested() {
    if (!me || !postId) return;
    await supabase.from("post_prefs").upsert({ post_id: postId, user_id: me, kind: "not_interested" }).then(() => undefined, () => undefined);
    Alert.alert("تمام", "هنقلل من الفيديوهات المشابهة.");
    ctl.onNotInterested();
  }

  async function doRemix() {
    if (!post) return;
    if (remix === "pending") {
      Alert.alert("طلبك مستني", "لسه صاحب الفيديو ماوافقش. أول ما يوافق هيوصلك إشعار.");
      return;
    }
    if (remix === "disabled" || remix === "declined" || remix === "blocked") {
      Alert.alert("الريميكس مش متاح", REMIX_LABEL[remix]);
      return;
    }
    setBusy("remix");
    try {
      const r = await requestRemix(post.id);
      if (r.status === "approved") {
        onClose();
        router.push({ pathname: "/post/new", params: { remixOf: post.id, remixName: post.profiles?.display_name || handle || "ونس", remixHandle: handle ?? "" } } as never);
      } else if (r.status === "pending") {
        setRemix("pending");
        Alert.alert("طلب الريميكس اتبعت", "صاحب الفيديو هيوصله إشعار فيه موافقة أو رفض، وأول ما يوافق تقدر تعمل ريميكس.");
      } else {
        setRemix(r.status);
        Alert.alert("الريميكس مش متاح", REMIX_LABEL[r.status] ?? "جرّب تاني");
      }
    } catch (e) {
      Alert.alert("الطلب مش اتبعت", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function interested() {
    if (!me || !postId) return;
    await supabase.from("post_prefs").delete().eq("user_id", me).eq("post_id", postId).eq("kind", "not_interested");
    const { error } = await supabase.from("post_prefs").upsert({ post_id: postId, user_id: me, kind: "interested" }, { onConflict: "user_id,post_id,kind" });
    Alert.alert(error ? "فشل" : "تمام", error ? errorMessage(error) : "هنعرض لك أكتر من الفيديوهات دي.");
  }
  async function why() {
    if (!me || !post) return;
    const reasons: string[] = [];
    const [fr, fo, pr] = await Promise.all([
      supabase.from("friends").select("user_a").or(`and(user_a.eq.${me},user_b.eq.${post.author_id}),and(user_a.eq.${post.author_id},user_b.eq.${me})`).limit(1),
      supabase.from("follows").select("follower_id").eq("follower_id", me).eq("followed_id", post.author_id).limit(1),
      supabase.from("posts").select("created_at, likes_count, comments_count, audience").eq("id", post.id).maybeSingle(),
    ]);
    if (fr.data?.length) reasons.push("صاحب الفيديو من أصدقائك.");
    if (fo.data?.length) reasons.push("أنت بتتابع صاحب الفيديو.");
    const d = pr.data as { created_at?: string; likes_count?: number | null; comments_count?: number | null; audience?: string | null } | null;
    if (d?.audience === "public" && !reasons.length) reasons.push("الفيديو عام وبيظهر للكل.");
    if ((d?.likes_count ?? 0) + (d?.comments_count ?? 0) >= 5) reasons.push("عليه تفاعل كبير من ناس كتير.");
    if (d?.created_at && Date.now() - new Date(d.created_at).getTime() < 86400000) reasons.push("فيديو جديد من آخر 24 ساعة.");
    Alert.alert("ليه ظهر لي ده؟", (reasons.length ? reasons.join("\n") : "ظهر ضمن الفيديوهات العامة.") + "\n\nاضغط «يهمني» أو «مش لي» عشان نضبط اللي بيظهر لك.");
  }
  async function techReport() {
    if (!me || !postId) return;
    const { error } = await supabase.from("content_reports").insert({ reporter_id: me, post_id: postId, reason: "تقرير فني: حصل خطأ ما في الفيديو" });
    Alert.alert(error ? "التقرير فشل" : "وصلنا التقرير", error ? errorMessage(error) : "هنراجع المشكلة الفنية. شكرًا.");
  }
  async function toggleComments(next: boolean) {
    if (!postId) return;
    setCommentsOn(next);
    const { error } = await supabase.from("posts").update({ allow_comments: next }).eq("id", postId);
    if (error) { setCommentsOn(!next); Alert.alert("فشل", errorMessage(error)); }
  }

  const Chip = ({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) => (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]}>
      <Text style={[styles.chipText, on && { color: colors.ink }]}>{label}</Text>
    </Pressable>
  );
  const Sw = ({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) => (
    <Pressable onPress={() => onChange(!value)} hitSlop={8} style={{ width: 42, height: 24, borderRadius: 12, backgroundColor: value ? colors.gold : colors.surface3, justifyContent: "center", paddingHorizontal: 3, alignItems: value ? "flex-end" : "flex-start" }}>
      <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: value ? colors.ink : colors.muted }} />
    </Pressable>
  );

  const playback = (
    <View style={styles.playBox}>
      <Text style={styles.sec}>التشغيل</Text>
      <View style={styles.chips}>{[0.5, 1, 1.5, 2].map((s) => <Chip key={s} on={ctl.speed === s} label={`${s}×`} onPress={() => ctl.setSpeed(s)} />)}</View>
      <View style={styles.chips}>
        <Chip on={ctl.loop} label={ctl.loop ? "تكرار شغّال" : "تكرار"} onPress={() => ctl.setLoop(!ctl.loop)} />
        <Chip on={ctl.autoNext} label={ctl.autoNext ? "تشغيل التالي تلقائيًا: شغّال" : "تشغيل التالي تلقائيًا"} onPress={() => ctl.setAutoNext(!ctl.autoNext)} />
      </View>
      <Text style={styles.sub}>جودة العرض</Text>
      <View style={styles.chips}>
        {QUALITY_OPTIONS.map((o) => (
          <Chip key={o.key} on={prefs.quality === o.key} label={o.label} onPress={() => void setMediaPrefs({ quality: o.key as QualityChoice })} />
        ))}
      </View>
      <Text style={styles.sub}>
        {hasRd
          ? "الفيديو ده فيه نسخ 720p و480p، والأصل محفوظ زي ما هو. «تلقائي» بيختار حسب الشبكة."
          : "الفيديو ده اترفع قبل النسخ المضغوطة، فبيتشغّل بالأصلي بس. الفيديوهات الجديدة فيها 720p و480p."}
      </Text>
      <Text style={styles.sub}>ارتاح شوية (مؤقّت النوم)</Text>
      <View style={styles.chips}>{[0, 5, 15, 30].map((m) => <Chip key={m} on={ctl.sleepMin === m} label={m ? `${m} د` : "بدون"} onPress={() => ctl.setSleepMin(m)} />)}</View>
    </View>
  );

  const playRows: SheetSection = {
    key: "playrows",
    items: [
      { key: "pure", label: "عرض من غير كتابة", icon: "play-circle-outline", hint: "يخفّي الأزرار والنصوص", trailing: <Sw value={false} onChange={() => { onClose(); ctl.purity(); }} />, onPress: () => undefined },
      { key: "autonext", label: "تشغيل التالي تلقائيًا", icon: "play", trailing: <Sw value={ctl.autoNext} onChange={ctl.setAutoNext} />, onPress: () => undefined },
      { key: "lang", label: "الترجمة والصوت واللغة", icon: "document-text-outline", badge: "جديد", onPress: () => router.push("/settings-media" as never) },
    ],
  };
  const actionsSection: SheetSection = {
    key: "share",
    title: "إجراءات",
    items: [
      { key: "share", label: "شارك", icon: "send-outline", onPress: () => setShareOpen(true) },
      { key: "dl", label: "نزّله", icon: "download-outline", hint: mine ? undefined : "لو صاحبه سمح", onPress: () => void download(), busy: busy === "download" },
      { key: "copy", label: "انسخ الرابط", icon: "link-outline", onPress: () => void copyToClipboard(link) },
      { key: "save", label: saved ? "شيل اللقطة من المحفوظات" : "احفظ اللقطة", icon: saved ? "bookmark" : "bookmark-outline", onPress: () => void toggleSave(), busy: busy === "save" },
      ...(post?.body ? [{ key: "copytext", label: "انسخ الكلام اللي مكتوب", icon: "copy-outline" as const, onPress: () => void copyToClipboard(post.body) }] : []),
    ],
  };

  const sections: SheetSection[] = mine
    ? [
        playRows,
        {
          key: "owner",
          title: "صاحب الفيديو",
          items: [
            { key: "stats", label: "إحصائيات الفيديو", icon: "stats-chart-outline", hint: ins ? `${ins.views} مشاهدة · ${ins.reach} وصول · ${ins.reactions} تفاعل` : "مشاهدات · وصول · تفاعلات · حفظ", onPress: () => undefined },
            { key: "cover", label: busy === "cover" ? "برفع الغلاف…" : "غيّر غلاف الفيديو", icon: "image-outline", onPress: () => void changeCover() },
            { key: "dlwho", label: "مين يقدر ينزّله", icon: "people-outline", hint: "الجميع / الأصدقاء / أنا بس", badge: "الجميع", onPress: () => setPostOpen(true) },
            { key: "comm", label: "التعليقات", icon: "chatbubble-outline", hint: commentsOn ? "مفتوحة" : "مقفولة", onPress: () => void toggleComments(!commentsOn), trailing: <Sw value={commentsOn} onChange={(v) => void toggleComments(v)} /> },
            { key: "wm", label: "علامة مائية على المنزّل", icon: "water-outline", hint: "اسمك وبطاقة نهاية ونس — مفتوحة افتراضيًا", trailing: <Sw value={wmOn} onChange={toggleWatermark} />, onPress: () => undefined },
            { key: "all", label: "تعديل · الجمهور · تثبيت · أرشفة", icon: "document-text-outline", onPress: () => setPostOpen(true) },
            { key: "remixset", label: "إعدادات الريميكس", icon: "git-compare-outline", hint: "مين يقدر يعمل ريميكس لفيديوهاتك", onPress: () => router.push("/remix" as never) },
          ],
        },
        actionsSection,
      ]
    : [
        playRows,
        {
          key: "wanas",
          title: "اهتماماتي",
          items: [
            { key: "interested", label: "يهمني", icon: "heart-outline", hint: "أكتر من ده", onPress: () => void interested() },
            { key: "notint", label: "مش لي", icon: "close", hint: "أقل من ده", onPress: () => void notInterested() },
            { key: "why", label: "ليه ظهر لي؟", icon: "search-outline", onPress: () => void why() },
            { key: "remix", label: remix === "approved" ? "ريميكس (متاح)" : "ريميكس", icon: "git-compare-outline", hint: REMIX_LABEL[remix], badge: remix === "approved" ? "متاح" : remix === "pending" ? "مستني" : null, onPress: () => { onClose(); setTimeout(() => setRemixOpen(true), 250); } },
          ],
        },
        actionsSection,
        {
          key: "safety",
          title: "الأمان",
          items: [
            { key: "hideauthor", label: "ارتاح من صاحب الفيديو", icon: "person-outline", hint: "كتم الحساب", onPress: () => void hideAuthor() },
            { key: "all", label: "حظر الحساب", icon: "person-outline", danger: true, onPress: () => setPostOpen(true) },
            { key: "tech", label: "حصل خطأ ما (تقرير فني)", icon: "bug-outline", onPress: () => void techReport() },
          ],
        },
      ];

  return (
    <>
      {mark.nodes}
      <RemixSheet visible={remixOpen} postId={postId} authorName={post?.profiles?.display_name || handle} handle={handle} title={post?.body} onClose={() => setRemixOpen(false)} />
      <ActionSheet
        visible={visible}
        onClose={onClose}
        title="خيارات الفيديو"
        pill={mine ? "فيديوك" : "فيديو غيرك"}
        extra={playback}
        sections={sections}
      />
      <SoftBoundary name="ShareSheet"><ShareSheet
        visible={shareOpen}
        target={post ? { kind: "post", id: post.id, authorName: post.profiles?.display_name || post.profiles?.username, body: post.body, mediaUrl: post.media_url, mediaType: "video" } : null}
        onClose={() => setShareOpen(false)}
      /></SoftBoundary>
      <SoftBoundary name="PostActionsSheet"><PostActionsSheet
        visible={postOpen}
        post={post ? { id: post.id, author_id: post.author_id, body: post.body, allow_comments: post.allow_comments, music: post.music, media_url: post.media_url, media_type: post.media_type } : null}
        isMine={mine}
        onClose={() => setPostOpen(false)}
        onChanged={() => setPostOpen(false)}
      /></SoftBoundary>
    </>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    playBox: { paddingHorizontal: 2 },
    sec: { color: colors.muted, fontWeight: "800", textAlign: "right", marginBottom: 6, fontSize: 13, fontFamily: "Cairo_700Bold" },
    sub: { color: colors.muted, textAlign: "right", fontSize: 11.5, marginTop: 8, marginBottom: 2 },
    chips: { flexDirection: "row-reverse", gap: 8, flexWrap: "wrap", marginTop: 4 },
    chip: { backgroundColor: colors.surface2, borderRadius: 18, paddingHorizontal: 18, paddingVertical: 8 },
    chipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
    chipText: { color: colors.text, fontSize: 12.5, fontFamily: "Cairo_600SemiBold" },
  })
);
