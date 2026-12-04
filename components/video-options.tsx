import { getContentPref } from "@/lib/content-prefs";
import { SoftBoundary } from "@/components/soft-boundary";
import { softDone } from "@/lib/soft-done";
import React, { useEffect, useState } from "react";
import { Alert } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { downloadPostMedia } from "@/lib/download";
import { pickImage, saveToGallery } from "@/lib/media";
import { showSnack } from "@/lib/dialog";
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
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

export type PlayerCtl = {
  speed: number; setSpeed: (n: number) => void;
  loop: boolean; setLoop: (b: boolean) => void;
  dataSaver: boolean; setDataSaver: (b: boolean) => void;
  sleepMin: number; setSleepMin: (n: number) => void;
  autoNext: boolean; setAutoNext: (b: boolean) => void; hasNext?: boolean;
  purity: boolean; setPurity: (b: boolean) => void;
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
export function VideoOptions({
  visible,
  postId,
  ctl,
  onClose,
  mediaUrl,
  authorId,
}: {
  visible: boolean;
  postId?: string;
  ctl: PlayerCtl;
  onClose: () => void;
  mediaUrl?: string | null;
  authorId?: string | null;
}) {
  const router = useRouter();
  const [post, setPost] = useState<Post | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [postOpen, setPostOpen] = useState(false);
  const [ins, setIns] = useState<{ views: number; reach: number; reactions: number; comments: number; shares: number; saves: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState("");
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
      const { data, error } = await supabase
        .from("posts")
        .select("id, author_id, body, allow_comments, media_url, media_type, likes_count, comments_count, music, audience, profiles!posts_author_id_fkey(display_name, username)")
        .eq("id", postId)
        .maybeSingle();
      let p = (data as unknown as Post) ?? null;
      let why = error?.message ?? (p ? "" : "no_row");
      // الصف ممكن يرجع فاضي لو سياسة الظهور بتحجبه عن الحساب ده؛ بنجيب الحد الأدنى اللي التنزيل محتاجه
      // وبعدها نكمّل بالرابط اللي الفيديو شغال بيه أصلاً، عشان التنزيل يشتغل لأي حد شايف الكليب.
      if (!p) {
        const { data: bare, error: bareErr } = await supabase
          .from("posts")
          .select("id, author_id, media_url, allow_comments, music, media_type")
          .eq("id", postId)
          .maybeSingle();
        const b = (bare as unknown as Partial<Post> | null) ?? null;
        why = bareErr?.message ?? why;
        if (b?.id) {
          p = {
            id: b.id,
            author_id: b.author_id ?? "",
            body: null,
            allow_comments: b.allow_comments ?? true,
            media_url: b.media_url ?? mediaUrl ?? null,
            media_type: b.media_type ?? "video",
            likes_count: null,
            comments_count: null,
            music: (b.music ?? null) as Record<string, unknown> | null,
          } as Post;
        }
      }
      if (!p && (mediaUrl || authorId)) {
        p = {
          id: postId,
          author_id: authorId ?? "",
          body: null,
          allow_comments: true,
          media_url: mediaUrl ?? null,
          media_type: "video",
          likes_count: null,
          comments_count: null,
          music: null,
        } as Post;
      }
      setLoadErr(p ? "" : why);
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
  }, [visible, postId, mediaUrl, authorId]);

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
    const src = post?.media_url || mediaUrl || null;
    if (!postId || !src) {
      Alert.alert("مفيش ملف", "الفيديو مش متاح للتنزيل." + (loadErr ? `\n(${loadErr})` : ""));
      return;
    }
    setBusy("download");
    try {
      const r = await downloadPostMedia(postId, src, `wanas-${postId}.mp4`, {
        gallery: false,
        authorId: post?.author_id || authorId || undefined,
      });
      if (!r.ok || !r.uri) throw new Error(r.message ?? "التنزيل مش متاح");
      let finalUri = r.uri;
      // علامة ونس + بطاقة نهاية لصاحب الفيديو (افتراضيًا مفتوحة، والملاك يقدروا يقفلوها)
      if (wmOn) {
        // شارة في الركن (لوجو ونس + @صاحب الفيديو) + بطاقة النهاية زي الأصل
        const [badge, end] = [await mark.makeBadge(), await mark.makeEndCard()];
        const processed = await processVideo(finalUri, { quality: "original", badgePng: badge, endCardPng: end });
        if (processed) finalUri = processed;
        else showSnack("معالجة العلامة المائية فشلت، اتحفظ الفيديو بدونها");
      }
      const saved = await saveToGallery(finalUri);
      if (saved) showSnack("اتحفظ في المعرض");
      else showSnack("مقدرناش نحفظ في المعرض، اتأكد من إذن الصور");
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
      softDone();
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
    // «تقليل الكليبات المتشابهة»: نخبّي كمان باقي كليبات نفس الصاحب من الموجز
    try {
      if ((await getContentPref("clips", "notInterested", true)) !== false) {
        const { data: src } = await supabase.from("posts").select("author_id").eq("id", postId).maybeSingle();
        const authorId = (src as { author_id?: string } | null)?.author_id;
        if (authorId && authorId !== me) {
          const { data: more } = await supabase.from("posts").select("id").eq("author_id", authorId).eq("media_type", "video").is("deleted_at", null).limit(60);
          const rows = ((more ?? []) as { id: string }[]).map((r) => ({ post_id: r.id, user_id: me, kind: "not_interested" }));
          if (rows.length) await supabase.from("post_prefs").upsert(rows);
        }
      }
    } catch { /* اختياري */ }
    softDone();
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

  const [sub, setSub] = useState<null | "speed" | "quality" | "sleep">(null);
  const qLabel = QUALITY_OPTIONS.find((o) => o.key === prefs.quality)?.label ?? "تلقائي";
  const check = (on: boolean) => (on ? <Ionicons name="checkmark-circle" size={20} color={colors.goldText} /> : undefined);
  const subSections: SheetSection[] =
    sub === "speed"
      ? [{ key: "sp", items: [0.5, 1, 1.5, 2].map((v) => ({ key: `s${v}`, label: `${v}×`, icon: "speedometer-outline" as const, trailing: check(ctl.speed === v), onPress: () => { ctl.setSpeed(v); setSub(null); } })) }]
      : sub === "quality"
        ? [{ key: "q", items: QUALITY_OPTIONS.map((o) => ({ key: String(o.key), label: o.label, icon: "options-outline" as const, trailing: check(prefs.quality === o.key), onPress: () => { void setMediaPrefs({ quality: o.key as QualityChoice }); setSub(null); } })) }]
        : [{ key: "sl", items: [0, 5, 15, 30].map((m) => ({ key: `m${m}`, label: m ? `${m} دقيقة` : "بدون", icon: "moon-outline" as const, trailing: check(ctl.sleepMin === m), onPress: () => { ctl.setSleepMin(m); setSub(null); } })) }];
  const subTitle = sub === "speed" ? "سرعة التشغيل" : sub === "quality" ? "جودة العرض" : "ارتاح شوية";
  const subHint = sub === "quality" ? (hasRd ? "الفيديو ده فيه نسخ 720p و480p، والأصل محفوظ زي ما هو. «تلقائي» بيختار حسب الشبكة." : "الفيديو ده اترفع قبل النسخ المضغوطة، فبيتشغّل بالأصلي بس.") : sub === "sleep" ? "الفيديو هيقف لوحده بعد المدة دي." : null;

  const playRows: SheetSection = {
    key: "playrows",
    layout: "grid",
    items: [
      { key: "speed", label: "سرعة التشغيل", icon: "speedometer-outline", state: `${ctl.speed}×`, onPress: () => setSub("speed") },
      { key: "quality", label: "جودة العرض", icon: "options-outline", state: qLabel, onPress: () => setSub("quality") },
      { key: "sleep", label: "ارتاح شوية", icon: "moon-outline", state: ctl.sleepMin ? `${ctl.sleepMin} دقيقة` : "بدون", onPress: () => setSub("sleep") },
      { key: "loop", label: "تكرار", icon: "repeat-outline", toggle: ctl.loop, state: ctl.loop ? "شغّال" : "مقفول", onPress: () => ctl.setLoop(!ctl.loop) },
      { key: "autonext", label: "تشغيل التالي", icon: "play-skip-forward-outline", toggle: ctl.autoNext, state: ctl.autoNext ? "شغّال" : "مقفول", onPress: () => ctl.setAutoNext(!ctl.autoNext) },
      { key: "autoplay", label: "تشغيل تلقائي", icon: "play-circle-outline", toggle: prefs.autoplay, state: prefs.autoplay ? "شغّال" : "مقفول", onPress: () => void setMediaPrefs({ autoplay: !prefs.autoplay }) },
      { key: "cellular", label: "التشغيل التلقائي على داتا الموبايل", icon: "cellular-outline", toggle: !prefs.wifiOnly, state: prefs.wifiOnly ? "مقفول" : "شغّال", onPress: () => void setMediaPrefs({ wifiOnly: !prefs.wifiOnly }) },
      { key: "pure", label: "عرض نضيف", icon: "eye-off-outline", toggle: ctl.purity, state: ctl.purity ? "شغّال" : "مقفول", onPress: () => ctl.setPurity(!ctl.purity) },
      { key: "lang", label: "الترجمة والصوت", icon: "language-outline", state: "اللغة", onPress: () => router.push("/settings-media" as never) },
    ],
  };
  const actionsSection: SheetSection = {
    key: "share",
    title: "إجراءات",
    layout: "grid",
    items: [
      { key: "share", label: "شارك", icon: "send-outline", onPress: () => setShareOpen(true) },
      { key: "dl", label: "نزّله", icon: "download-outline", state: mine ? undefined : "لو صاحبه سمح", onPress: () => void download(), busy: busy === "download" },
      { key: "copy", label: "انسخ الرابط", icon: "link-outline", onPress: () => void copyToClipboard(link) },
      { key: "save", label: saved ? "شيل الحفظ" : "احفظ", icon: saved ? "bookmark" : "bookmark-outline", state: saved ? "محفوظ" : undefined, onPress: () => void toggleSave(), busy: busy === "save" },
      ...(post?.body ? [{ key: "copytext", label: "انسخ الكلام", icon: "copy-outline" as const, onPress: () => void copyToClipboard(post.body) }] : []),
    ],
  };

  const sections: SheetSection[] = mine
    ? [
        playRows,
        {
          key: "owner",
          title: "صاحب الفيديو",
          layout: "grid",
          items: [
            { key: "stats", label: "إحصائيات", icon: "stats-chart-outline", state: ins ? `${ins.views} مشاهدة` : "الأرقام", onPress: () => setPostOpen(true) },
            { key: "cover", label: "الغلاف", icon: "image-outline", state: busy === "cover" ? "برفع…" : "غيّره", onPress: () => void changeCover() },
            { key: "dlwho", label: "مين ينزّله", icon: "people-outline", state: "الجميع", onPress: () => setPostOpen(true) },
            { key: "comm", label: "التعليقات", icon: "chatbubble-outline", toggle: commentsOn, state: commentsOn ? "التعليقات: مفتوحة" : "التعليقات: مقفولة", onPress: () => void toggleComments(!commentsOn) },
            { key: "wm", label: "علامة مائية", icon: "water-outline", toggle: wmOn, state: wmOn ? "شغّالة" : "مقفولة", onPress: () => void toggleWatermark(!wmOn) },
            { key: "all", label: "إدارة المنشور", icon: "settings-outline", state: "تعديل · تثبيت · أرشفة", onPress: () => setPostOpen(true) },
            { key: "remixset", label: "الريميكس", icon: "git-compare-outline", state: "إعدادات", onPress: () => router.push("/remix" as never) },
          ],
        },
        actionsSection,
      ]
    : [
        playRows,
        {
          key: "wanas",
          title: "اهتماماتي",
          layout: "grid",
          items: [
            { key: "interested", label: "يهمني", icon: "heart-outline", state: "أكتر من ده", onPress: () => void interested() },
            { key: "notint", label: "مش لي", icon: "close-circle-outline", state: "أقل من ده", onPress: () => void notInterested() },
            { key: "why", label: "ليه ظهر لي؟", icon: "search-outline", onPress: () => void why() },
            { key: "remix", label: "ريميكس", icon: "git-compare-outline", state: remix === "approved" ? "متاح" : remix === "pending" ? "مستني" : "اطلب", onPress: () => { setTimeout(() => setRemixOpen(true), 150); } },
          ],
        },
        actionsSection,
        {
          key: "safety",
          title: "الأمان",
          layout: "grid",
          items: [
            { key: "hideauthor", label: "ارتاح منه", icon: "volume-mute-outline", state: "كتم الحساب", onPress: () => void hideAuthor() },
            { key: "block", label: "حظر الحساب", icon: "ban-outline", danger: true, onPress: () => setPostOpen(true) },
            { key: "tech", label: "خطأ ما", icon: "bug-outline", state: "تقرير فني", onPress: () => void techReport() },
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
        sections={sections}
      />
      <ActionSheet visible={visible && sub !== null} onClose={() => setSub(null)} title={subTitle} subtitle={subHint} sections={subSections} />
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
