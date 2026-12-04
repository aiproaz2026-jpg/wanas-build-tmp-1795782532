import { SoftBoundary } from "@/components/soft-boundary";
import { softDone } from "@/lib/soft-done";
import { wanasAppLink, wanasWebLink } from "@/lib/links";
import { copyText } from "@/lib/copy-text";
import { showSnack } from "@/lib/dialog";
import { DownloadPrivacySheet } from "@/components/download-privacy";
import { ShareCardModal } from "@/components/share-card";
import { ShareSheet } from "@/components/share-sheet";
import { ActionSheet, type SheetItem, type SheetSection } from "@/components/action-sheet";
import { publicMediaUrl, saveToGallery } from "@/lib/media";
import { downloadPostMedia } from "@/lib/download";
import { remixStatus, requestRemix, type RemixStatus } from "@/lib/remix";
import { useWanasMark } from "@/components/watermark-card";
import { processVideo } from "@/lib/video-process";
import { captureRef } from "react-native-view-shot";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";

import { friendlyError } from "@/lib/error-text";
/**
 * قائمة المنشور (⋯) — زي فيسبوك/إنستجرام + خيارات ونس:
 * نسخ الرابط · مشاركة داخل ونس وخارجها · حفظ · تنزيل · تحويل لكارت ·
 * ريميكس (بموافقة صاحب المحتوى) · إخفاء · إبلاغ · حظر · تعليقات · تعديل · أرشفة · حذف.
 * الشيت مقسّم مجموعات بأيقونات وشرح، وبيتبع الثيم (فاتح/غامق) وRTL.
 */
export type PostActionsPost = {
  id: string;
  author_id: string;
  body: string | null;
  allow_comments?: boolean | null;
  music?: Record<string, unknown> | null;
  media_url?: string | null;
  media_type?: string | null;
  media?: unknown;
};

const REMIX_LABEL: Record<RemixStatus, string> = {
  self: "ده محتواك",
  none: "ابعت طلب لصاحب المحتوى",
  pending: "طلبك مستني موافقته",
  approved: "موافق — تقدر تعمله دلوقتي",
  declined: "صاحب المحتوى رفض",
  disabled: "صاحب المحتوى قافل الريميكس",
  blocked: "مش متاح",
  missing: "المحتوى مش متاح",
  anon: "سجّل دخولك الأول",
};

export function PostActionsSheet({
  visible,
  post,
  isMine,
  onClose,
  onChanged,
}: {
  visible: boolean;
  post: PostActionsPost | null;
  isMine: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [dlOpen, setDlOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [card, setCard] = useState<{ text: string; handle: string | null; img: string | null } | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(post?.body ?? "");
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [allowComments, setAllowComments] = useState(!!post?.allow_comments);
  const [author, setAuthor] = useState<{ username: string | null; name: string | null }>({ username: null, name: null });
  const [remix, setRemix] = useState<RemixStatus>("none");
  const [wmOn, setWmOn] = useState(true);
  const [audOpen, setAudOpen] = useState(false);
  const [audNow, setAudNow] = useState<string | null>(null);
  // علامة ونس على المنزّل: شارة @صاحب المحتوى على الفيديو، وختم على الصورة
  const [wmSrc, setWmSrc] = useState<string | null>(null);
  const wmRef = useRef<View>(null);
  const wmDone = useRef<((u: string | null) => void) | null>(null);

  const mark = useWanasMark(author.username);
  const media = post?.media_type ?? null;
  const isVideo = (media ?? "").toLowerCase() === "video";
  const music = (post?.music ?? {}) as { wm?: number; hidden_profile?: boolean; rmx?: string | null; remix_of?: string };

  useEffect(() => {
    if (!visible || !post) return;
    setDraft(post.body ?? "");
    setAllowComments(!!post.allow_comments);
    setWmOn(music.wm !== 0);
    void (async () => {
      const { data } = await supabase.from("profiles").select("username, display_name").eq("id", post.author_id).maybeSingle();
      setAuthor({ username: data?.username ?? null, name: data?.display_name ?? null });
      if (!isMine) {
        const st = await remixStatus(post.id);
        setRemix(st.status);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, post?.id]);

  if (!post) return null;
  const link = wanasWebLink(`/post/${post.id}`);
  const handle = author.username;

  /** ختم «WANAS · @صاحب المحتوى» على الصورة قبل الحفظ (نفس علامة كارت المنشور). */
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

  async function why() {
    if (!post) return;
    const { data: au } = await supabase.auth.getUser();
    const me = au.user?.id;
    const reasons: string[] = [];
    if (me) {
      const [fr, fo, pr] = await Promise.all([
        supabase.from("friends").select("user_a").or(`and(user_a.eq.${me},user_b.eq.${post.author_id}),and(user_a.eq.${post.author_id},user_b.eq.${me})`).limit(1),
        supabase.from("follows").select("follower_id").eq("follower_id", me).eq("followed_id", post.author_id).limit(1),
        supabase.from("posts").select("created_at, likes_count, comments_count, audience").eq("id", post.id).maybeSingle(),
      ]);
      if (fr.data?.length) reasons.push("صاحب المنشور من أصدقائك.");
      if (fo.data?.length) reasons.push("أنت بتتابع صاحب المنشور.");
      const d = pr.data as { created_at?: string; likes_count?: number | null; comments_count?: number | null; audience?: string | null } | null;
      if (d?.audience === "public" && !reasons.length) reasons.push("المنشور عام وبيظهر للكل.");
      if ((d?.likes_count ?? 0) + (d?.comments_count ?? 0) >= 5) reasons.push("عليه تفاعل كبير من ناس كتير.");
      if (d?.created_at && Date.now() - new Date(d.created_at).getTime() < 86400000) reasons.push("منشور جديد من آخر 24 ساعة.");
    }
    Alert.alert("ليه ظهر لي ده؟", (reasons.length ? reasons.join("\n") : "ظهر ضمن الأخبار العامة.") + "\n\nتقدر تضغط «مهتم» أو «غير مهتم» عشان نضبط اللي بيظهر لك.");
  }

  async function makeCard() {
    if (!post) return;
    const { data } = await supabase.from("posts").select("media_type, media_url, audience, profiles!posts_author_id_fkey(username)").eq("id", post.id).maybeSingle();
    const d = data as unknown as { media_type?: string | null; media_url?: string | null; profiles?: { username?: string } | null } | null;
    setCard({ text: post.body ?? "", handle: d?.profiles?.username ?? null, img: d?.media_type === "image" ? publicMediaUrl(d.media_url) : null });
  }

  async function save() {
    if (!post) return;
    setBusy("save");
    try {
      const { error } = await supabase.from("saves").upsert({ user_id: (await supabase.auth.getUser()).data.user?.id, post_id: post.id });
      if (error) throw error;
      onClose();
    } catch (e) {
      Alert.alert("الحفظ فشل", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(null);
    }
  }

  async function copyLink() {
    await copyText(link);
    softDone();
    onClose();
  }

  async function download() {
    if (!post?.media_url) {
      Alert.alert("مفيش حاجة تتنزّل", "المنشور ده مفيهوش صورة أو فيديو أو ملف.");
      return;
    }
    setBusy("download");
    try {
      const name = post.media_url.split("/").pop() ?? `wanas-${post.id}`;
      // بننزّل الملف الخام في الكاش الأول (من غير حفظ في المعرض)، نركّب العلامة، وبعدين نحفظ الناتج
      const r = await downloadPostMedia(post.id, post.media_url, name, { gallery: false });
      if (!r.ok || !r.uri) throw new Error(r.message ?? "التنزيل مش متاح");
      let finalUri = r.uri;
      const kind = (post.media_type ?? "").toLowerCase();
      if (wmOn) {
        if (kind === "video") {
          const badge = await mark.makeBadge();
          const processed = await processVideo(finalUri, { quality: "original", badgePng: badge, endCardPng: null });
          if (processed) finalUri = processed;
          else showSnack("معالجة العلامة المائية فشلت، اتحفظ الفيديو بدونها");
        } else if (kind === "image") {
          const w = await watermark(finalUri);
          if (w) finalUri = w;
        }
      }
      if (!(await saveToGallery(finalUri))) showSnack("مقدرناش نحفظ في المعرض، اتأكد من إذن الصور");
      else softDone();
    } catch (e) {
      Alert.alert("التحميل فشل", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(null);
    }
  }

  async function doRemix() {
    if (!post) return;
    if (remix === "pending") {
      Alert.alert("طلبك مستني", "لسه صاحب المحتوى ماوافقش. أول ما يوافق هيوصلك إشعار.");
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
        router.push({ pathname: "/post/new", params: { remixOf: post.id, remixName: author.name || handle || "ونس", remixHandle: handle ?? "" } } as never);
      } else if (r.status === "pending") {
        setRemix("pending");
        Alert.alert("طلب الريميكس اتبعت", "صاحب المحتوى هيوصله إشعار فيه موافقة أو رفض، وأول ما يوافق تقدر تعمل الريميكس.");
      } else if (r.status === "self") {
        Alert.alert("ده محتواك", "الريميكس بيتعمل على محتوى غيرك.");
      } else {
        setRemix(r.status);
        Alert.alert("الريميكس مش متاح", REMIX_LABEL[r.status] ?? "جرّب تاني");
      }
    } catch (e) {
      Alert.alert("الطلب مش اتبعت", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(null);
    }
  }

  async function hide() {
    if (!post) return;
    setBusy("hide");
    try {
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (!uid) throw new Error("محتاج تسجيل دخول");
      const { error } = await supabase.from("hidden_posts").upsert({ user_id: uid, post_id: post.id }, { onConflict: "user_id,post_id" });
      if (error) throw error;
      softDone();
      onChanged?.();
      onClose();
    } catch (e) {
      Alert.alert("مقدرناش نخبّيه", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(null);
    }
  }

  async function report() {
    if (!post) return;
    if (reportReason.trim().length < 5) {
      Alert.alert("اكتب سبب", "قولنا السبب عشان المراجعة تبقى دقيقة.");
      return;
    }
    setBusy("report");
    try {
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (!uid) throw new Error("محتاج تسجيل دخول");
      const { error } = await supabase.from("content_reports").insert({ reporter_id: uid, post_id: post.id, reported_user_id: post.author_id, reason: reportReason.trim(), status: "open", kind: "content" });
      if (error) throw error;
      setReporting(false);
      setReportReason("");
      Alert.alert("وصلنا بلاغك", "شكرًا — فريق المراجعة هيشوفه.");
      onClose();
    } catch (e) {
      Alert.alert("البلاغ مش اتبعت", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(null);
    }
  }

  async function block() {
    if (!post) return;
    setBusy("block");
    try {
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (!uid) throw new Error("محتاج تسجيل دخول");
      const { error } = await supabase.from("blocks").insert({ blocker_id: uid, blocked_id: post.author_id });
      if (error) throw error;
      softDone();
      onChanged?.();
      onClose();
    } catch (e) {
      Alert.alert("الحظر فشل", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(null);
    }
  }

  function setAudience() {
    if (!post) return;
    void supabase.from("posts").select("audience").eq("id", post.id).maybeSingle().then(({ data }) => setAudNow((data as { audience?: string } | null)?.audience ?? null));
    setAudOpen(true);
  }
  async function applyAudience(value: string) {
    if (!post) return;
    const prev = audNow;
    setAudNow(value);
    const { error } = await supabase.from("posts").update({ audience: value }).eq("id", post.id);
    if (error) { setAudNow(prev); return; }
    onChanged?.();
  }

  async function toggleHideOnProfile() {
    if (!post) return;
    setBusy("hideprofile");
    try {
      const hidden = !!music.hidden_profile;
      const { error } = await supabase.rpc("patch_post_music", { p_post: post.id, p_patch: { hidden_profile: !hidden } as never });
      if (error) throw error;
      Alert.alert(hidden ? "رجع على ملفك" : "اتخفى من ملفك", hidden ? "المنشور ظاهر تاني في ملفك." : "المنشور لسه موجود وتقدر تظهره تاني من نفس القائمة.");
      onChanged?.();
    } catch (e) {
      Alert.alert("معرفناش", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(null);
    }
  }

  async function toggleWatermark(next: boolean) {
    if (!post) return;
    setWmOn(next);
    try {
      const { error } = await supabase.rpc("patch_post_music", { p_post: post.id, p_patch: { wm: next ? 1 : 0 } as never });
      if (error) throw error;
    } catch (e) {
      setWmOn(!next);
      Alert.alert("مش تم", friendlyError(e, "جرّب تاني"));
    }
  }

  async function togglePin() {
    if (!post) return;
    setBusy("pin");
    try {
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (!uid) throw new Error("محتاج تسجيل دخول");
      const { data: cur } = await supabase.from("posts").select("pinned_at").eq("id", post.id).maybeSingle();
      const pinned = !!(cur as { pinned_at?: string | null } | null)?.pinned_at;
      if (!pinned) {
        const { count } = await supabase.from("posts").select("id", { count: "exact", head: true }).eq("author_id", uid).not("pinned_at", "is", null);
        if ((count ?? 0) >= 3) {
          Alert.alert("وصلت للحد", "تقدر تثبّت 3 منشورات بس — شيل تثبيت واحد الأول.");
          setBusy(null);
          return;
        }
      }
      const { error } = await supabase.from("posts").update({ pinned_at: pinned ? null : new Date().toISOString() }).eq("id", post.id);
      if (error) throw error;
      Alert.alert(pinned ? "اتشال التثبيت" : "اتثبّت", pinned ? "المنشور رجع لمكانه." : "المنشور هيظهر أول حاجة في ملفك (حتى 3 مثبّتة).");
      onChanged?.();
      onClose();
    } catch (e) {
      Alert.alert("التثبيت فشل", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(null);
    }
  }

  async function insights() {
    if (!post) return;
    const { data } = await supabase.from("posts").select("likes_count, comments_count, created_at").eq("id", post.id).maybeSingle();
    const { count: shares } = await supabase.from("shares").select("id", { count: "exact", head: true }).eq("post_id", post.id);
    const { count: saves } = await supabase.from("saves").select("post_id", { count: "exact", head: true }).eq("post_id", post.id);
    const d = data as { likes_count?: number; comments_count?: number } | null;
    Alert.alert("إحصائيات المنشور", ` تفاعلات: ${d?.likes_count ?? 0}\n تعليقات: ${d?.comments_count ?? 0}\n↗ مشاركات: ${shares ?? 0}\n حفظ: ${saves ?? 0}`);
  }

  async function setPref(kind: "interested" | "not_interested" | "muted" | "notify", msg: string) {
    if (!post) return;
    const uid = (await supabase.auth.getUser()).data.user?.id;
    if (!uid) return;
    const opposite = kind === "interested" ? "not_interested" : kind === "not_interested" ? "interested" : null;
    if (opposite) await supabase.from("post_prefs").delete().eq("user_id", uid).eq("post_id", post.id).eq("kind", opposite);
    const { error } = await supabase.from("post_prefs").upsert({ user_id: uid, post_id: post.id, kind }, { onConflict: "user_id,post_id,kind" });
    Alert.alert(error ? "فشل" : "تمام", error ? error.message : msg);
    if (!error) {
      onChanged?.();
      onClose();
    }
  }

  async function unfollowAuthor() {
    if (!post) return;
    const uid = (await supabase.auth.getUser()).data.user?.id;
    if (!uid) return;
    const { error } = await supabase.from("follows").delete().eq("follower_id", uid).eq("followed_id", post.author_id);
    Alert.alert(error ? "فشل" : "اتلغت المتابعة", error ? error.message : "لسه أصدقاء لو كنتوا كده.");
    if (!error) onClose();
  }

  async function unfriendAuthor() {
    if (!post) return;
    Alert.alert("إلغاء الصداقة", "متأكد؟", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "إلغاء الصداقة",
        style: "destructive",
        onPress: async () => {
          const uid = (await supabase.auth.getUser()).data.user?.id;
          if (!uid) return;
          const { error } = await supabase.from("friends").delete().or(`and(user_a.eq.${uid},user_b.eq.${post.author_id}),and(user_a.eq.${post.author_id},user_b.eq.${uid})`);
          Alert.alert(error ? "فشل" : "اتلغت الصداقة", error?.message ?? "");
          if (!error) onClose();
        },
      },
    ]);
  }

  async function toggleComments(next: boolean) {
    if (!post) return;
    setAllowComments(next);
    setBusy("comments");
    try {
      const { error } = await supabase.from("posts").update({ allow_comments: next }).eq("id", post.id);
      if (error) throw error;
      onChanged?.();
    } catch (e) {
      setAllowComments(!next);
      Alert.alert("مقدرناش نغيّر التعليقات", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(null);
    }
  }

  async function saveEdit() {
    if (!post) return;
    setBusy("edit");
    try {
      const { error } = await supabase.from("posts").update({ body: draft.trim(), edited_at: new Date().toISOString() }).eq("id", post.id);
      if (error) throw error;
      setEditing(false);
      softDone();
      onChanged?.();
      onClose();
    } catch (e) {
      Alert.alert("التعديل فشل", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(null);
    }
  }

  async function archive() {
    if (!post) return;
    setBusy("archive");
    try {
      const { error } = await supabase.from("posts").update({ archived_at: new Date().toISOString() }).eq("id", post.id);
      if (error) throw error;
      softDone();
      onChanged?.();
      onClose();
    } catch (e) {
      Alert.alert("الأرشفة فشلت", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(null);
    }
  }

  function remove() {
    if (!post) return;
    Alert.alert("حذف المنشور", "متأكد؟ المنشور هيختفي من عند كل الناس.", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "احذف",
        style: "destructive",
        onPress: async () => {
          setBusy("delete");
          const { error } = await supabase.from("posts").update({ deleted_at: new Date().toISOString() }).eq("id", post.id);
          setBusy(null);
          if (error) {
            Alert.alert("الحذف فشل", error.message);
            return;
          }
          showSnack("المنشور اتحذف", {
            actionLabel: "تراجع",
            onAction: async () => {
              await supabase.from("posts").update({ deleted_at: null }).eq("id", post.id);
              onChanged?.();
            },
          });
          onChanged?.();
          onClose();
        },
      },
    ]);
  }

  const I = {
    save: { key: "save", label: "حفظ في المحفوظات", icon: "bookmark-outline" as const, onPress: () => void save(), busy: busy === "save" },
    share: { key: "share", label: "مشاركة على صفحتي", icon: "send-outline" as const, onPress: () => setShareOpen(true) },
    card: { key: "card", label: "حوّل لكارت", icon: "image-outline" as const, onPress: () => void makeCard() },
    copy: { key: "copy", label: "انسخ الرابط", icon: "link-outline" as const, onPress: () => void copyLink() },
    copytext: { key: "copytext", label: "انسخ النص", icon: "copy-outline" as const, onPress: () => { void copyText(post.body); onClose(); } },
  };
  const textItems = post.body?.trim() ? [I.copytext] : [];

  const remixItem: SheetItem | null =
    !isMine && post.media_url && (isVideo || (media ?? "").toLowerCase() === "image")
      ? { key: "remix", label: remix === "approved" ? "ريميكس (متاح)" : "ريميكس", icon: "git-compare-outline", hint: REMIX_LABEL[remix], badge: remix === "approved" ? "متاح" : remix === "pending" ? "مستني" : null, onPress: () => void doRemix(), busy: busy === "remix" }
      : null;

  const mineSections: SheetSection[] = [
    { key: "actions", title: "إجراءات سريعة", layout: "grid", items: [I.save, I.share, I.card, I.copy, ...textItems] },
    {
      key: "privacy",
      title: "الجمهور والخصوصية",
      layout: "grid",
      items: [
        { key: "aud", label: "الجمهور", icon: "people-outline", state: "غيّر", onPress: setAudience },
        { key: "dlpriv", label: "خصوصية التنزيل", icon: "download-outline", state: "حسب النوع", onPress: () => setDlOpen(true) },
        { key: "hideprofile", label: "إخفاء من ملفي", icon: "eye-off-outline", toggle: !!music.hidden_profile, state: music.hidden_profile ? "مخفي" : "ظاهر", busy: busy === "hideprofile", onPress: () => void toggleHideOnProfile() },
        ...(isVideo || media ? [{ key: "wm", label: "وسم مائي", icon: "bookmark-outline" as const, toggle: wmOn, state: wmOn ? "شغّال" : "مقفول", onPress: () => void toggleWatermark(!wmOn) }] : []),
      ],
    },
    {
      key: "interact",
      title: "التفاعل",
      layout: "grid",
      items: [
        { key: "comments", label: "التعليقات", icon: "chatbubble-outline", toggle: allowComments, state: allowComments ? "التعليقات: مفتوحة" : "التعليقات: مقفولة", busy: busy === "comments", onPress: () => void toggleComments(!allowComments) },
        { key: "remixset", label: "الريميكس", icon: "git-compare-outline", state: "إعدادات", onPress: () => router.push("/remix" as never) },
        { key: "stats", label: "إحصائيات", icon: "stats-chart-outline", state: "شوف الأرقام", onPress: () => void insights() },
      ],
    },
    {
      key: "manage",
      title: "إدارة المنشور",
      layout: "grid",
      items: [
        { key: "edit", label: "تعديل", icon: "create-outline", onPress: () => { const mt = (post?.media_type ?? "").toLowerCase(); const hasMedia = Array.isArray(post?.media) ? (post!.media as unknown[]).length > 0 : mt.startsWith("image") || mt.startsWith("video"); if (hasMedia && post) { onClose(); router.push({ pathname: "/edit-post", params: { id: post.id } } as never); } else setEditing(true); } },
        { key: "pin", label: "تثبيت", icon: "pin-outline", state: "في ملفي", onPress: () => void togglePin(), busy: busy === "pin" },
        { key: "archive", label: "أرشفة", icon: "archive-outline", state: "مش حذف", onPress: () => void archive(), busy: busy === "archive" },
      ],
    },
  ];
  const dangerFooter = isMine ? (
    <Pressable style={styles.dangerCard} onPress={() => { onClose(); setTimeout(remove, 120); }} accessibilityRole="button" accessibilityLabel="حذف المنشور">
      <Ionicons name="trash-outline" size={20} color={colors.red} />
      <View style={{ flex: 1 }}>
        <Text style={styles.dangerTitle}>حذف المنشور</Text>
        <Text style={styles.dangerHint}>بيختفي من عند الكل، وتقدر تتراجع بعدها</Text>
      </View>
    </Pressable>
  ) : null;

  const otherSections: SheetSection[] = [
    {
      key: "actions",
      title: "إجراءات",
      items: [
        I.save,
        I.share,
        { key: "dl", label: "تنزيل", icon: "download-outline", hint: "صور · فيديو · ملف · فويس · صوت + تنزيل الكل", onPress: () => void download(), busy: busy === "download" },
        I.card,
        I.copy,
        ...textItems,
      ],
    },
    {
      key: "wanas",
      title: "اهتماماتي",
      items: [
        ...(remixItem ? [remixItem] : []),
        { key: "interested", label: "مهتم", icon: "heart-outline", onPress: () => setPref("interested", "هنعرضلك منشورات زي دي أكتر.") },
        { key: "notint", label: "غير مهتم", icon: "close", onPress: () => setPref("not_interested", "مش هتشوف منشورات زي دي.") },
        { key: "why", label: "ليه ظهر لي ده؟", icon: "search-outline", onPress: () => void why() },
        { key: "hide", label: "إخفاء المنشور", icon: "eye-outline", onPress: () => void hide(), busy: busy === "hide" },
      ],
    },
    {
      key: "account",
      title: "الأمان والمتابعة",
      items: [
        { key: "mute", label: "كتم المنشور", icon: "volume-high-outline", onPress: () => setPref("muted", "اتكتم المنشور ده.") },
        { key: "notify", label: "إشعارات المنشور", icon: "notifications-outline", onPress: () => setPref("notify", "هيجيلك إشعار لما حد يتفاعل على المنشور ده.") },
        { key: "unfollow", label: "إلغاء المتابعة", icon: "person-outline", onPress: () => void unfollowAuthor() },
        { key: "unfriend", label: "إلغاء الصداقة", icon: "person-outline", onPress: () => void unfriendAuthor() },
        { key: "report", label: "بلّغ عن المنشور", icon: "ellipsis-horizontal", danger: true, onPress: () => setReporting(true) },
        { key: "block", label: "حظر صاحب المنشور", icon: "person-outline", danger: true, onPress: () => void block(), busy: busy === "block" },
      ],
    },
  ];

  return (
    <>
      <DownloadPrivacySheet visible={dlOpen} postId={post.id} onClose={() => setDlOpen(false)} />
      <ShareCardModal visible={!!card} onClose={() => setCard(null)} text={card?.text} handle={card?.handle} imageUrl={card?.img} />
      <SoftBoundary name="ShareSheet"><ShareSheet visible={shareOpen} target={{ kind: "post", id: post.id, authorName: author.name || handle, body: post.body, mediaUrl: post.media_url ?? null, mediaType: post.media_type ?? null }} onClose={() => setShareOpen(false)} onDone={() => { onChanged?.(); }} /></SoftBoundary>

      {editing ? (
        <Modalish visible={visible} onClose={onClose} title="تعديل المنشور">
          <TextInput value={draft} onChangeText={setDraft} multiline style={styles.input} placeholder="نص المنشور" placeholderTextColor={colors.muted} />
          <Pressable style={styles.primary} onPress={() => void saveEdit()} disabled={busy === "edit"}>
            {busy === "edit" ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryText}>حفظ التعديل</Text>}
          </Pressable>
        </Modalish>
      ) : reporting ? (
        <Modalish visible={visible} onClose={() => setReporting(false)} title="بلّغ عن المنشور">
          <TextInput value={reportReason} onChangeText={setReportReason} multiline style={styles.input} placeholder="اكتب السبب (إساءة · spam · محتوى مؤذي)" placeholderTextColor={colors.muted} />
          <Pressable style={styles.primary} onPress={() => void report()} disabled={busy === "report"}>
            {busy === "report" ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryText}>ابعت البلاغ</Text>}
          </Pressable>
        </Modalish>
      ) : (
        <ActionSheet
          visible={visible}
          onClose={onClose}
          title="خيارات المنشور"
          pill={isMine ? "منشورك" : "منشور غيرك"}
          sections={isMine ? mineSections : otherSections}
          footer={dangerFooter}
        />
      )}
      <ActionSheet
        visible={audOpen}
        onClose={() => setAudOpen(false)}
        title="تغيير الجمهور"
        subtitle="مين يشوف المنشور؟"
        sections={[{
          key: "aud",
          items: ([["للكل", "public", "globe-outline"], ["للأصدقاء", "friends", "people-outline"], ["الدائرة القريبة", "close_friends", "heart-circle-outline"], ["أنا فقط", "private", "lock-closed-outline"]] as [string, string, string][]).map(([label, value, icon]) => ({
            key: value,
            label,
            icon: icon as never,
            trailing: audNow === value ? <Ionicons name="checkmark-circle" size={20} color={colors.goldText} /> : undefined,
            onPress: () => { void applyAudience(value); },
          })),
        }]}
      />
      {mark.nodes}
      {!!wmSrc && (
        <View ref={wmRef} collapsable={false} style={{ position: "absolute", left: -4000, top: 0, width: 1080, height: 1080 }}>
          <Image source={{ uri: wmSrc }} style={{ width: 1080, height: 1080 }} resizeMode="contain" onLoad={() => void onWmLoad()} onError={() => { wmDone.current?.(null); wmDone.current = null; setWmSrc(null); }} />
          <View style={{ position: "absolute", top: 32, right: 32, alignItems: "flex-end", gap: 8 }}>
            <Image source={require("../assets/images/wanas-mark-white.png")} style={{ width: 130, height: 117, opacity: 0.95 }} />
            {!!author.username && <Text style={{ color: "#fff", fontSize: 44, opacity: 0.9, textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 6 }}>{`@${author.username}`}</Text>}
          </View>
        </View>
      )}
    </>
  );
}

/** شيت بسيط للكتابة (تعديل/بلاغ) بنفس شكل شيت الإجراءات. */
function Modalish({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  return (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      title={title}
      sections={[]}
      extra={<View style={{ gap: 10 }}>{children}</View>}
    />
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    input: { backgroundColor: colors.background, borderRadius: 12, borderWidth: 1, borderColor: colors.border, color: colors.text, padding: 12, textAlign: "right", minHeight: 90, textAlignVertical: "top", fontFamily: "Cairo_400Regular" },
    dangerCard: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: "rgba(237,85,101,0.12)", borderColor: "rgba(237,85,101,0.45)", borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
    dangerTitle: { color: colors.red, fontSize: 14.5, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    dangerHint: { color: colors.muted, fontSize: 11.5, fontFamily: "Cairo_400Regular", textAlign: "right" },
    primary: { backgroundColor: colors.gold, borderRadius: 999, height: 48, alignItems: "center", justifyContent: "center" },
    primaryText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  })
);
