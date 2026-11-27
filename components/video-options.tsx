import React, { useEffect, useState } from "react";
import { Alert, Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { downloadPostMedia } from "@/lib/download";
import { pickImage } from "@/lib/media";
import { uploadWithProgress } from "@/lib/upload";
import { copyText as copyToClipboard } from "@/lib/copy-text";
import { wanasWebLink } from "@/lib/links";
import { errorMessage } from "@/lib/errors";
import { PostActionsSheet } from "@/components/post-actions";
import { ShareSheet } from "@/components/share-sheet";
import { themedStyles } from "@/lib/theme-runtime";

export type PlayerCtl = {
  speed: number; setSpeed: (n: number) => void;
  loop: boolean; setLoop: (b: boolean) => void;
  dataSaver: boolean; setDataSaver: (b: boolean) => void;
  sleepMin: number; setSleepMin: (n: number) => void;
  purity: () => void;
  autoNext: boolean; setAutoNext: (b: boolean) => void; hasNext: boolean;
  onNotInterested: () => void;
  onClose: () => void;
};
type Post = { id: string; author_id: string; body: string | null; allow_comments: boolean | null; media_url: string | null; likes_count: number | null; comments_count: number | null; profiles?: { display_name: string | null; username: string | null } | null };

/** «خيارات الفيديو» — قايمة ونس الكاملة: التشغيل، المشاركة والحفظ، وللمالك: الجمهور والتعليقات والتعديل والأرشفة والحذف والإحصائيات. */
export function VideoOptions({ visible, postId, ctl, onClose }: { visible: boolean; postId?: string; ctl: PlayerCtl; onClose: () => void }) {
  const [post, setPost] = useState<Post | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [postOpen, setPostOpen] = useState(false);
  const [views, setViews] = useState<number | null>(null);
  const [ins, setIns] = useState<{ views: number; reach: number; reactions: number; comments: number; shares: number; saves: number } | null>(null);
  const [dl, setDl] = useState<"all" | "friends" | "me">("all");
  const [wm, setWm] = useState(true);
  const [commentsOn, setCommentsOn] = useState(true);
  const [coverBusy, setCoverBusy] = useState(false);

  useEffect(() => {
    if (!visible || !postId) return;
    void (async () => {
      const uid = (await supabase.auth.getUser()).data.user?.id ?? null;
      setMe(uid);
      const { data } = await supabase.from("posts").select("id, author_id, body, allow_comments, media_url, likes_count, comments_count, profiles!posts_author_id_fkey(display_name, username)").eq("id", postId).maybeSingle();
      setPost((data as unknown as Post) ?? null);
      const { data: mus } = await supabase.from("posts").select("music").eq("id", postId).maybeSingle();
      setDl(((mus?.music as { dl?: "all" | "friends" | "me" } | null)?.dl) ?? "all");
      setWm(((mus?.music as { wm?: number | string } | null)?.wm) !== 0 && ((mus?.music as { wm?: number | string } | null)?.wm) !== "0");
      setCommentsOn(!!(data as { allow_comments?: boolean | null } | null)?.allow_comments);
      if (data && (data as { author_id: string }).author_id === uid) {
        const { data: i } = await supabase.rpc("get_post_insights", { p_post: postId });
        if (i) setIns(i as typeof ins);
      }
      if (uid) {
        const { data: s } = await supabase.from("saves").select("post_id").eq("user_id", uid).eq("post_id", postId).maybeSingle();
        setSaved(!!s);
      }
      const { count } = await supabase.from("post_reactions").select("post_id", { count: "exact", head: true }).eq("post_id", postId);
      setViews(count ?? 0);
    })();
  }, [visible, postId]);

  const mine = !!post && me === post.author_id;
  const link = postId ? wanasWebLink(`/post/${postId}`) : "";

  async function toggleSave() {
    if (!me || !postId) return;
    const { error } = saved ? await supabase.from("saves").delete().eq("user_id", me).eq("post_id", postId) : await supabase.from("saves").upsert({ user_id: me, post_id: postId });
    if (error) Alert.alert("الحفظ فشل", errorMessage(error)); else { setSaved(!saved); Alert.alert(saved ? "اتشالت من المحفوظات" : "اتحفظ", saved ? "" : "الفيديو في محفوظاتك."); }
  }
  async function copyLink() { await copyToClipboard(link); }
  async function copyText() { await copyToClipboard(post?.body); }
  async function download() {
    try { if (!postId || !post?.media_url) throw new Error("مفيش ملف"); const r = await downloadPostMedia(postId, post.media_url, `wanas-${postId}.mp4`); if (!r.ok) throw new Error(r.message ?? "التنزيل مش متاح"); } catch (e) { Alert.alert("التحميل فشل", errorMessage(e)); }
  }
  async function setDlScope(k: "all" | "friends" | "me") {
    if (!postId) return;
    const { error } = await supabase.rpc("patch_post_music", { p_post: postId, p_patch: { dl: k } });
    if (error) Alert.alert("مش تم", errorMessage(error)); else setDl(k);
  }
  async function changeCover() {
    if (!postId || !me) return;
    const img = await pickImage();
    if (!img) return;
    setCoverBusy(true);
    try {
      const path = await uploadWithProgress(me, img, () => undefined);
      const { error } = await supabase.rpc("patch_post_music", { p_post: postId, p_patch: { vc: path } });
      if (error) throw error;
      Alert.alert("اتغيّر الغلاف", "الغلاف الجديد هيظهر في الأخبار.");
    } catch (e) { Alert.alert("تغيير الغلاف فشل", errorMessage(e)); }
    finally { setCoverBusy(false); }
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
    const { error } = await supabase.from("posts").update({ allow_comments: next }).eq("id", postId);
    if (error) Alert.alert("فشل", errorMessage(error)); else setCommentsOn(next);
  }
  async function toggleWm(next: boolean) {
    if (!postId) return;
    const { error } = await supabase.rpc("patch_post_music", { p_post: postId, p_patch: { wm: next ? 1 : 0 } });
    if (error) Alert.alert("فشل", errorMessage(error)); else setWm(next);
  }

  async function hideAuthor() {
    if (!me || !post) return;
    const { error } = await supabase.from("muted_users").upsert({ muter_id: me, muted_user_id: post.author_id });
    if (error) Alert.alert("فشل", errorMessage(error)); else { Alert.alert("ارتحت", "مش هتشوف فيديوهات صاحب الفيديو ده تاني."); ctl.onNotInterested(); }
  }
  async function notInterested() {
    if (!me || !postId) return;
    await supabase.from("post_prefs").upsert({ post_id: postId, user_id: me, kind: "not_interested" }).then(() => undefined, () => undefined);
    Alert.alert("تمام", "هنقلل من الفيديوهات المشابهة."); ctl.onNotInterested();
  }
  async function report() {
    if (!me || !postId) return;
    const { error } = await supabase.from("content_reports").insert({ reporter_id: me, post_id: postId, reason: "بلاغ عن فيديو" });
    Alert.alert(error ? "البلاغ فشل" : "وصلنا بلاغك", error ? errorMessage(error) : "الإدارة هتراجع الفيديو.");
  }

  const Chip = ({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) => (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]}><Text style={[styles.chipText, on && { color: colors.ink }]}>{label}</Text></Pressable>
  );
  const Row = ({ icon, label, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean }) => (
    <Pressable onPress={onPress} style={styles.row} accessibilityLabel={label}><Ionicons name={icon} size={21} color={danger ? colors.red : colors.goldText} /><Text style={[styles.rowText, danger && { color: colors.red }]}>{label}</Text></Pressable>
  );

  return (
    <>
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <Pressable style={styles.back} onPress={onClose}><Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.grab} />
          <Text style={styles.title}>{mine ? "خيارات الفيديو بتاعي" : "خيارات الفيديو"}</Text>
          <ScrollView style={{ maxHeight: 520 }} showsVerticalScrollIndicator={false}>
            <Text style={styles.sec}>التشغيل</Text>
            <View style={styles.chips}>{[0.5, 1, 1.5, 2].map((s) => <Chip key={s} on={ctl.speed === s} label={`${s}×`} onPress={() => ctl.setSpeed(s)} />)}</View>
            <View style={styles.chips}>
              <Chip on={!ctl.dataSaver} label="جودة أصلية" onPress={() => ctl.setDataSaver(false)} />
              <Chip on={ctl.dataSaver} label="توفير النت" onPress={() => ctl.setDataSaver(true)} />
              <Chip on={ctl.loop} label={ctl.loop ? "تكرار شغّال" : "تكرار"} onPress={() => ctl.setLoop(!ctl.loop)} />
            </View>
            <Text style={styles.sub}>ارتاح شوية (مؤقّت النوم)</Text>
            <View style={styles.chips}>{[0, 5, 15, 30].map((m) => <Chip key={m} on={ctl.sleepMin === m} label={m ? `${m} د` : "بدون"} onPress={() => ctl.setSleepMin(m)} />)}</View>
            <View style={styles.chips}>
              <Chip on={ctl.autoNext} label={ctl.autoNext ? "تشغيل التالي تلقائيًا: شغّال" : "تشغيل التالي تلقائيًا"} onPress={() => ctl.setAutoNext(!ctl.autoNext)} />
            </View>
            <Row icon="sparkles-outline" label="عرض من غير كتابة (يخفّي الأزرار والعنوان والوصف)" onPress={() => { onClose(); ctl.purity(); }} />

            {!!postId && (<>
              <Text style={styles.sec}>شارك واحفظ</Text>
              <Row icon="paper-plane-outline" label="شارك تاني (على صفحتي / قصتي / ونسة / الشلة)" onPress={() => setShareOpen(true)} />
              <Row icon={saved ? "bookmark" : "bookmark-outline"} label={saved ? "شيله من المحفوظات" : "احفظه في المحفوظات"} onPress={() => void toggleSave()} />
              <Row icon="link-outline" label="انسخ الرابط" onPress={() => void copyLink()} />
              {!!post?.body && <Row icon="copy-outline" label="انسخ الكلام اللي كتبه" onPress={() => void copyText()} />}
              <Row icon="download-outline" label="نزّله على جهازي" onPress={() => void download()} />

              {mine ? (<>
                <Text style={styles.sec}>تحكّم صاحب الفيديو</Text>
                <Text style={styles.stats}>
                  {ins ? `👁 مشاهدات: ${ins.views} · وصول: ${ins.reach} شخص\n❤️ تفاعلات: ${ins.reactions} · 💬 تعليقات: ${ins.comments}\n↗ مشاركات: ${ins.shares} · 🔖 حفظ: ${ins.saves}` : `إحصائيات: ${views ?? 0} تفاعل (مش مشاهدات) · ${post?.comments_count ?? 0} تعليق`}
                </Text>
                <View style={styles.chips}>
                  <Chip on={commentsOn} label={commentsOn ? "التعليقات: مفتوحة" : "التعليقات: مقفولة"} onPress={() => void toggleComments(!commentsOn)} />
                  <Chip on={wm} label={wm ? "وسم مائي على التنزيل: شغّال" : "وسم مائي على التنزيل: مقفول"} onPress={() => void toggleWm(!wm)} />
                </View>
                <Row icon="image-outline" label={coverBusy ? "برفع الغلاف…" : "غيّر غلاف الفيديو"} onPress={() => void changeCover()} />
                <Text style={styles.sub}>مين يقدر ينزّل الفيديو؟ (تقييد داخل ونس بس، مش حماية كاملة)</Text>
                <View style={styles.chips}>
                  {([["all", "الجميع"], ["friends", "الأصدقاء"], ["me", "أنا بس"]] as const).map(([k, l]) => <Chip key={k} on={dl === k} label={l} onPress={() => void setDlScope(k)} />)}
                </View>
                <Row icon="settings-outline" label="تعديل، الجمهور، التعليقات، التثبيت، الأرشفة، المسح" onPress={() => setPostOpen(true)} />
              </>) : (<>
                <Text style={styles.sec}>اهتماماتي</Text>
                <Row icon="thumbs-up-outline" label="يهمني (أكتر من ده)" onPress={() => void interested()} />
                <Row icon="help-circle-outline" label="ليه ظهر لي ده؟" onPress={() => void why()} />
                <Text style={styles.sec}>لو مش عاجبك</Text>
                <Row icon="eye-off-outline" label="مش مهتم بالنوع ده" onPress={() => void notInterested()} />
                <Row icon="moon-outline" label="ارتاح من صاحب الفيديو" onPress={() => void hideAuthor()} />
                <Row icon="flag-outline" label="بلّغ عن الفيديو" onPress={() => void report()} danger />
                <Row icon="bug-outline" label="حصل خطأ ما (تقرير فني)" onPress={() => void techReport()} />
                <Row icon="settings-outline" label="خيارات المنشور (حظر وغيره)" onPress={() => setPostOpen(true)} />
              </>)}
            </>)}
          </ScrollView>
        </Pressable></Pressable>
      </Modal>
      <ShareSheet visible={shareOpen} target={post ? { kind: "post", id: post.id, authorName: post.profiles?.display_name || post.profiles?.username, body: post.body, mediaUrl: post.media_url, mediaType: "video" } : null} onClose={() => setShareOpen(false)} />
      <PostActionsSheet visible={postOpen} post={post} isMine={mine} onClose={() => setPostOpen(false)} onChanged={() => { setPostOpen(false); }} />
    </>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  back: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 16, paddingBottom: 26 },
  grab: { alignSelf: "center", width: 44, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 8 },
  title: { color: colors.text, fontSize: 17, fontWeight: "800", textAlign: "right", marginBottom: 4 },
  sec: { color: colors.goldText, fontWeight: "800", textAlign: "right", marginTop: 14, marginBottom: 6, fontSize: 12.5 },
  sub: { color: colors.muted, textAlign: "right", fontSize: 12, marginTop: 8, marginBottom: 4 },
  chips: { flexDirection: "row-reverse", gap: 8, flexWrap: "wrap", marginTop: 4 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 7 },
  chipOn: { backgroundColor: colors.gold, borderColor: colors.gold }, chipText: { color: colors.text, fontSize: 12.5 },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingVertical: 11 },
  rowText: { color: colors.text, fontSize: 14, textAlign: "right", flex: 1 },
  stats: { color: colors.text, textAlign: "right", paddingVertical: 6 },
}));
