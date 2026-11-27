import { wanasWebLink } from "@/lib/links";
import { copyText } from "@/lib/copy-text";
import { DownloadPrivacySheet } from "@/components/download-privacy";
import { ShareCardModal } from "@/components/share-card";
import { publicMediaUrl } from "@/lib/media";
import React, { useState } from "react";
import { ActivityIndicator, Alert, Modal, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { shareWanas } from "@/lib/share";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";

/**
 * قائمة المنشور (⋯) — القسم 17 من الدليل:
 * حفظ · مشاركة داخل ونس وخارجها · إخفاء المنشور · الإبلاغ · حظر صاحب المنشور ·
 * تفعيل/إيقاف التعليقات (لصاحب المنشور) · تعديل · أرشفة · حذف منطقي.
 * كل إجراء بيكتب في قاعدة البيانات فعلًا وبيرجّع رسالة نجاح/فشل صريحة.
 */
export type PostActionsPost = {
  id: string;
  author_id: string;
  body: string | null;
  allow_comments?: boolean | null; music?: Record<string, unknown> | null;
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
  const [busy, setBusy] = useState<string | null>(null);
  const [dlOpen, setDlOpen] = useState(false);
  const [card, setCard] = useState<{ text: string; handle: string | null; img: string | null } | null>(null);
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
    const { data } = await supabase.from("posts").select("media_type, media_url, profiles!posts_author_id_fkey(username)").eq("id", post.id).maybeSingle();
    const d = data as unknown as { media_type?: string | null; media_url?: string | null; profiles?: { username?: string } | null } | null;
    setCard({ text: post.body ?? "", handle: d?.profiles?.username ?? null, img: d?.media_type === "image" ? publicMediaUrl(d.media_url) : null });
  }
  const [allowComments, setAllowComments] = useState(!!post?.allow_comments);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(post?.body ?? "");
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState("");

  async function save() {
    if (!post) return;
    setBusy("save");
    try {
      const { error } = await supabase.from("saves").upsert({ user_id: (await supabase.auth.getUser()).data.user?.id, post_id: post.id });
      if (error) throw error;
      Alert.alert("اتحفظ", "المنشور بقى في المحفوظات بتاعتك.");
      onClose();
    } catch (e) {
      Alert.alert("الحفظ فشل", e instanceof Error ? e.message : "جرّب تاني");
    } finally {
      setBusy(null);
    }
  }

  async function shareInside() {
    if (!post) return;
    setBusy("share");
    try {
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (!uid) throw new Error("محتاج تسجيل دخول");
      // مشاركة على صفحتي (زي فيسبوك): منشور جديد على بروفايلي بيعرض الأصلي جواه
      const { data: orig } = await supabase.from("posts").select("id, music").eq("id", post.id).maybeSingle();
      const rootId = (orig?.music as { shared_post_id?: string } | null)?.shared_post_id ?? post.id;
      const { error: pe } = await supabase.from("posts").insert({ author_id: uid, body: "", audience: "public", music: { shared_post_id: rootId } as never });
      if (pe) throw pe;
      await supabase.from("shares").insert({ user_id: uid, post_id: rootId, share_type: "internal" }).then(() => undefined, () => undefined);
      Alert.alert("اتشارك على صفحتك", "المنشور ظهر على بروفايلك وفي أخبار أصحابك.");
      onChanged?.();
      onClose();
    } catch (e) {
      Alert.alert("المشاركة فشلت", e instanceof Error ? e.message : "جرّب تاني");
    } finally {
      setBusy(null);
    }
  }

  async function shareOutside() {
    if (!post) return;
    const url = wanasWebLink(`/post/${post.id}`);
    try {
      await shareWanas({ message: `${post.body ?? "منشور ونس"}\n${url}` });
    } catch {
      Alert.alert("رابط المنشور", url);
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
      Alert.alert("اتخبّى", "المنشور ده مش هيظهرلك تاني في الموجز.");
      onChanged?.();
      onClose();
    } catch (e) {
      Alert.alert("مقدرناش نخبّيه", e instanceof Error ? e.message : "جرّب تاني");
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
      const { error } = await supabase.from("content_reports").insert({
        reporter_id: uid,
        post_id: post.id,
        reported_user_id: post.author_id,
        reason: reportReason.trim(),
        status: "open",
        kind: "content",
      });
      if (error) throw error;
      setReporting(false);
      setReportReason("");
      Alert.alert("وصلنا بلاغك", "شكرًا — فريق المراجعة هيشوفه.");
      onClose();
    } catch (e) {
      Alert.alert("البلاغ مش اتبعت", e instanceof Error ? e.message : "جرّب تاني");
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
      Alert.alert("اتحظر", "مش هتشوف منشورات الشخص ده تاني.");
      onChanged?.();
      onClose();
    } catch (e) {
      Alert.alert("الحظر فشل", e instanceof Error ? e.message : "جرّب تاني");
    } finally {
      setBusy(null);
    }
  }

  async function setAudience() {
    if (!post) return;
    const opts: [string, string][] = [["للكل", "public"], ["للأصدقاء", "friends"], ["الدائرة القريبة", "close_friends"], ["أنا فقط", "only_me"]];
    Alert.alert("تغيير الجمهور", "مين يشوف المنشور؟", [
      ...opts.map(([label, value]) => ({
        text: label,
        onPress: async () => {
          const { error } = await supabase.from("posts").update({ audience: value }).eq("id", post.id);
          Alert.alert(error ? "التغيير فشل" : "اتغيّر", error ? error.message : `الجمهور دلوقتي: ${label}`);
          if (!error) { onChanged?.(); onClose(); }
        },
      })),
      { text: "إلغاء", style: "cancel" as const },
    ]);
  }

  const isPhotoPost = !!(post?.music as { profile_change?: string } | null | undefined)?.profile_change;
  async function toggleHideOnProfile() {
    if (!post) return;
    setBusy("hide");
    try {
      const { data: cur } = await supabase.from("posts").select("music").eq("id", post.id).maybeSingle();
      const hidden = !!(cur?.music as { hidden_profile?: boolean } | null)?.hidden_profile;
      const { error } = await supabase.rpc("patch_post_music", { p_post: post.id, p_patch: { hidden_profile: !hidden } as never });
      if (error) throw error;
      Alert.alert(hidden ? "رجع على ملفك" : "اتخفى من ملفك", hidden ? "الصورة ظاهرة تاني في ملفك." : "المنشور لسه موجود وتقدر تظهره تاني من نفس القائمة.");
      onChanged?.();
    } catch (e) {
      Alert.alert("معرفناش", e instanceof Error ? e.message : "جرّب تاني");
    } finally {
      setBusy(null);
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
      Alert.alert("التثبيت فشل", e instanceof Error ? `${e.message} — شغّل migration 20261107000100` : "جرّب تاني");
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
    Alert.alert("إحصائيات المنشور", `❤️ تفاعلات: ${d?.likes_count ?? 0}\n💬 تعليقات: ${d?.comments_count ?? 0}\n↗ مشاركات: ${shares ?? 0}\n🔖 حفظ: ${saves ?? 0}`);
  }

  /** تفضيلات المنشور: مهتم / غير مهتم / كتم / إشعارات (جدول post_prefs). */
  async function setPref(kind: "interested" | "not_interested" | "muted" | "notify", msg: string) {
    if (!post) return;
    const uid = (await supabase.auth.getUser()).data.user?.id;
    if (!uid) return;
    const opposite = kind === "interested" ? "not_interested" : kind === "not_interested" ? "interested" : null;
    if (opposite) await supabase.from("post_prefs").delete().eq("user_id", uid).eq("post_id", post.id).eq("kind", opposite);
    const { error } = await supabase.from("post_prefs").upsert({ user_id: uid, post_id: post.id, kind }, { onConflict: "user_id,post_id,kind" });
    Alert.alert(error ? "فشل" : "تمام", error ? `${error.message} — شغّل migration 20261107000200` : msg);
    if (!error) { onChanged?.(); onClose(); }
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
      Alert.alert("مقدرناش نغيّر التعليقات", e instanceof Error ? e.message : "جرّب تاني");
    } finally {
      setBusy(null);
    }
  }

  async function saveEdit() {
    if (!post) return;
    setBusy("edit");
    try {
      const { error } = await supabase
        .from("posts")
        .update({ body: draft.trim(), edited_at: new Date().toISOString() })
        .eq("id", post.id);
      if (error) throw error;
      setEditing(false);
      Alert.alert("اتعدّل", "المنشور اتحدّث وبيظهر عليه «معدّل».");
      onChanged?.();
      onClose();
    } catch (e) {
      Alert.alert("التعديل فشل", e instanceof Error ? e.message : "جرّب تاني");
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
      Alert.alert("اتأرشف", "المنشور اتشال من الموجز بس محفوظ عندك.");
      onChanged?.();
      onClose();
    } catch (e) {
      Alert.alert("الأرشفة فشلت", e instanceof Error ? e.message : "جرّب تاني");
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
          Alert.alert("اتحذف", "المنشور اتشال. لو حذفته بالغلط تقدر ترجّعه.", [
            { text: "تمام", style: "cancel" },
            {
              text: "تراجع",
              onPress: async () => {
                await supabase.from("posts").update({ deleted_at: null }).eq("id", post.id);
                onChanged?.();
              },
            },
          ]);
          onChanged?.();
          onClose();
        },
      },
    ]);
  }

  if (!post) return null;

  return (
    <>
    <DownloadPrivacySheet visible={dlOpen} postId={post.id} onClose={() => setDlOpen(false)} />
    <ShareCardModal visible={!!card} onClose={() => setCard(null)} text={card?.text} handle={card?.handle} imageUrl={card?.img} />
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.handle} />
          {editing ? (
            <View style={{ gap: 10 }}>
              <Text style={styles.title}>تعديل المنشور</Text>
              <TextInput value={draft} onChangeText={setDraft} multiline style={styles.input} placeholder="نص المنشور" placeholderTextColor={colors.muted} />
              <Pressable style={styles.primary} onPress={saveEdit} disabled={busy === "edit"}>
                {busy === "edit" ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryText}>حفظ التعديل</Text>}
              </Pressable>
            </View>
          ) : reporting ? (
            <View style={{ gap: 10 }}>
              <Text style={styles.title}>بلّغ عن المنشور</Text>
              <TextInput value={reportReason} onChangeText={setReportReason} multiline style={styles.input} placeholder="اكتب السبب (إساءة · spam · محتوى مؤذي)" placeholderTextColor={colors.muted} />
              <Pressable style={styles.primary} onPress={report} disabled={busy === "report"}>
                {busy === "report" ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryText}>ابعت البلاغ</Text>}
              </Pressable>
            </View>
          ) : (
            <View style={{ gap: 4 }}>
              <Row icon="bookmark-outline" label="حفظ في المحفوظات" onPress={save} busy={busy === "save"} />
              <Row icon="share-social-outline" label="مشاركة على صفحتي" onPress={shareInside} busy={busy === "share"} />
              <Row icon="image-outline" label="حوّل لكارت" onPress={() => void makeCard()} />
              {!!post?.body?.trim() && <Row icon="copy-outline" label="نسخ النص" onPress={() => { void copyText(post.body); onClose(); }} />}
              <Row icon="link-outline" label="نسخ/مشاركة الرابط" onPress={shareOutside} />
              {isMine ? (
                <>
                  <View style={styles.switchRow}>
                    <Ionicons name="chatbubbles-outline" size={20} color={colors.text} />
                    <Text style={styles.rowLabel}>التعليقات</Text>
                    <Switch
                      value={allowComments}
                      onValueChange={toggleComments}
                      disabled={busy === "comments"}
                      trackColor={{ true: colors.gold, false: colors.border }}
                      thumbColor={allowComments ? colors.ink : colors.text}
                    />
                  </View>
                  <Row icon="create-outline" label="تعديل المنشور" onPress={() => setEditing(true)} />
                  <Row icon="people-outline" label="تغيير الجمهور" onPress={setAudience} />
                  <Row icon="download-outline" label="خصوصية التنزيل" onPress={() => setDlOpen(true)} />
                  {isPhotoPost && <Row icon="eye-off-outline" label="إخفاء / إظهار في ملفي (من غير حذف)" onPress={toggleHideOnProfile} busy={busy === "hide"} />}
                  <Row icon="pin-outline" label="تثبيت / إلغاء التثبيت في ملفي" onPress={togglePin} busy={busy === "pin"} />
                  <Row icon="stats-chart-outline" label="إحصائيات المنشور" onPress={insights} />
                  <Row icon="archive-outline" label="أرشفة (مش حذف)" onPress={archive} busy={busy === "archive"} />
                  <Row icon="trash-outline" label="حذف المنشور" onPress={remove} busy={busy === "delete"} danger />
                </>
              ) : (
                <>
                  <Row icon="eye-off-outline" label="إخفاء المنشور" onPress={hide} busy={busy === "hide"} />
                  <Row icon="help-circle-outline" label="ليه ظهر لي ده؟" onPress={() => void why()} />
                  <Row icon="thumbs-up-outline" label="مهتم" onPress={() => setPref("interested", "هنعرضلك منشورات زي دي أكتر.")} />
                  <Row icon="thumbs-down-outline" label="غير مهتم" onPress={() => setPref("not_interested", "مش هتشوف منشورات زي دي.")} />
                  <Row icon="volume-mute-outline" label="كتم المنشور" onPress={() => setPref("muted", "اتكتم المنشور ده.")} />
                  <Row icon="notifications-outline" label="إشعارات المنشور" onPress={() => setPref("notify", "هيجيلك إشعار لما حد يتفاعل على المنشور ده.")} />
                  <Row icon="person-remove-outline" label="إلغاء المتابعة" onPress={unfollowAuthor} />
                  <Row icon="heart-dislike-outline" label="إلغاء الصداقة" onPress={unfriendAuthor} />
                  <Row icon="flag-outline" label="بلّغ عن المنشور" onPress={() => setReporting(true)} danger />
                  <Row icon="ban-outline" label="حظر صاحب المنشور" onPress={block} busy={busy === "block"} danger />
                </>
              )}
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
    </>
  );
}

function Row({
  icon,
  label,
  onPress,
  busy,
  danger,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  busy?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable style={styles.row} onPress={onPress} disabled={busy}>
      <Ionicons name={icon} size={20} color={danger ? colors.red : colors.text} />
      <Text style={[styles.rowLabel, danger && { color: colors.red }]}>{label}</Text>
      {busy ? <ActivityIndicator size="small" color={colors.goldText} /> : <Ionicons name="chevron-back" size={15} color={colors.muted} />}
    </Pressable>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
    sheet: { backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, paddingBottom: 30, gap: 6 },
    handle: { width: 42, height: 4, borderRadius: 2, backgroundColor: colors.surface3, alignSelf: "center", marginBottom: 8 },
    title: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingVertical: 13, paddingHorizontal: 8 },
    switchRow: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingVertical: 9, paddingHorizontal: 8 },
    rowLabel: { color: colors.text, fontSize: 14, flex: 1, textAlign: "right" },
    input: { backgroundColor: colors.surface2, borderRadius: 12, borderWidth: 1, borderColor: colors.border, color: colors.text, padding: 12, textAlign: "right", minHeight: 90, textAlignVertical: "top" },
    primary: { backgroundColor: colors.gold, borderRadius: 999, height: 48, alignItems: "center", justifyContent: "center" },
    primaryText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  }),
);
