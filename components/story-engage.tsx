import { AppIcon } from "@/components/app-icon";
import { wanasWebLink } from "@/lib/links";
import React, { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, Modal, StyleSheet, Text, TextInput, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { friendIds } from "@/lib/social";
import { shareWanas } from "@/lib/share";
import { errorMessage } from "@/lib/errors";
import { armKeyboardFallback, reportKeyboardSnapshot, useKeyboardLift, useKbLiftMode } from "@/lib/keyboard-lift";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { Avatar } from "@/components/wanas-ui";
import { themedStyles } from "@/lib/theme-runtime";
import { sendDm } from "@/lib/dm-gw";

export type StoryRef = { kind: "home" | "public"; id: string; ownerId: string; mediaUrl: string; mediaType: string; caption?: string | null; allowComments?: boolean };

/** تفاعلات القصة: القيمة المخزّنة زي ما هي في الداتابيز، والرسم أيقونة مرسومة بستايل ونس (مفيش إيموجي في الواجهة). */
const REACTIONS: { value: string; icon: string; label: string }[] = [
  { value: "❤️", icon: "heart", label: "قلب" },
  { value: "😂", icon: "laugh", label: "ضحك" },
  { value: "😮", icon: "shock", label: "انبهار" },
  { value: "😢", icon: "cry", label: "حزن" },
  { value: "👏", icon: "clap", label: "تصفيق" },
  { value: "🤲", icon: "hands", label: "دعاء" },
];
type Cmt = { id: string; user_id: string; body: string; profiles?: { username: string | null; display_name: string | null } | null };

/** شريط تفاعل القصة (رد، تفاعل، تعليقات، مشاركة) — واحد لقصص الرئيسية وحكايات العامة. */
export function StoryEngage({ story, me, selfLift = true }: { story: StoryRef; me: string | null; selfLift?: boolean }) {
  const { lift } = useKeyboardLift();
  const liftMode = useKbLiftMode();
  const stickyOn = liftMode === "sticky";
  const rowLift = stickyOn || liftMode === "native" ? 0 : lift;
  const [reply, setReply] = useState("");
  const [mine, setMine] = useState<string | null>(null);
  const [counts, setCounts] = useState(0);
  const [cOpen, setCOpen] = useState(false);
  const [sOpen, setSOpen] = useState(false);
  const [cmts, setCmts] = useState<Cmt[]>([]);
  const [text, setText] = useState("");
  const [vOpen, setVOpen] = useState(false);
  const [viewers, setViewers] = useState<{ id: string; name: string; follows?: boolean }[]>([]);
  const [vCount, setVCount] = useState(0);
  const [friends, setFriends] = useState<{ id: string; name: string }[]>([]);
  const isOwner = me === story.ownerId;
  const canComment = story.allowComments !== false;

  const loadReactions = useCallback(async () => {
    const { data } = await supabase.from("story_reactions").select("user_id, emoji").eq("story_kind", story.kind).eq("story_id", story.id);
    setCounts(data?.length ?? 0);
    setMine(data?.find((r) => r.user_id === me)?.emoji ?? null);
  }, [story.kind, story.id, me]);
  const loadComments = useCallback(async () => {
    const { data } = await supabase.from("story_comments").select("id, user_id, body, profiles!story_comments_user_id_fkey(username, display_name)").eq("story_kind", story.kind).eq("story_id", story.id).is("deleted_at", null).order("created_at");
    setCmts((data ?? []) as unknown as Cmt[]);
  }, [story.kind, story.id]);
  const loadViewers = useCallback(async () => {
    if (!isOwner || story.kind !== "home") return;
    const { data } = await supabase.from("story_views").select("viewer_id").eq("story_id", story.id).limit(200);
    const ids = Array.from(new Set(((data ?? []) as { viewer_id: string }[]).map((r) => r.viewer_id)));
    setVCount(ids.length);
    if (!ids.length) { setViewers([]); return; }
    const { data: ps } = await supabase.from("profiles").select("id, username, display_name").in("id", ids);
    const by = new Map(((ps ?? []) as { id: string; username: string | null; display_name: string | null }[]).map((p) => [p.id, p.display_name || p.username || "ونس"]));
    // مين فيهم مش متابع لصاحب القصة — وسم «مش متابع» في قائمة المشاهدين
    const { data: fr } = await supabase.from("friends").select("user_a, user_b").or(`user_a.eq.${story.ownerId},user_b.eq.${story.ownerId}`).limit(1000);
    const followed = new Set(((fr ?? []) as { user_a: string; user_b: string }[]).map((r) => (r.user_a === story.ownerId ? r.user_b : r.user_a)));
    setViewers(ids.map((id) => ({ id, name: by.get(id) ?? "ونس", follows: followed.has(id) })));
  }, [isOwner, story.kind, story.id]);
  useEffect(() => { const t = setTimeout(() => { void loadReactions(); void loadComments(); void loadViewers(); }, 0); return () => clearTimeout(t); }, [loadReactions, loadComments, loadViewers]);

  async function react(e: string) {
    if (!me) return;
    const { error } = mine === e
      ? await supabase.from("story_reactions").delete().eq("story_kind", story.kind).eq("story_id", story.id).eq("user_id", me)
      : await supabase.from("story_reactions").upsert({ story_kind: story.kind, story_id: story.id, user_id: me, emoji: e }, { onConflict: "story_kind,story_id,user_id" });
    if (error) Alert.alert("التفاعل فشل", errorMessage(error)); else void loadReactions();
  }
  async function sendReply() {
    const body = reply.trim();
    if (!me || !body) return;
    const { error } = await sendDm({ sender_id: me, recipient_id: story.ownerId, body: `ردًا على قصتك: ${body}` });
    if (error) Alert.alert("الرد فشل", errorMessage(error)); else { setReply(""); Alert.alert("اتبعت", "ردّك وصل لصاحب القصة في الونسة."); }
  }
  async function addComment() {
    const body = text.trim();
    if (!me || !body) return;
    const { error } = await supabase.from("story_comments").insert({ story_kind: story.kind, story_id: story.id, owner_id: story.ownerId, user_id: me, body });
    if (error) Alert.alert("التعليق فشل", errorMessage(error)); else { setText(""); void loadComments(); }
  }
  async function delComment(id: string) {
    const { error } = await supabase.from("story_comments").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) Alert.alert("المسح فشل", errorMessage(error)); else void loadComments();
  }
  const link = `${wanasWebLink(`/${story.kind === "public" ? "public-stories" : "stories"}`)}`;
  async function openShare() {
    setSOpen(true);
    if (!me) return;
    const ids = await friendIds(me);
    if (!ids.length) return setFriends([]);
    const { data } = await supabase.from("profiles").select("id, username, display_name").in("id", ids.slice(0, 50));
    setFriends((data ?? []).map((p) => ({ id: p.id, name: p.display_name || p.username || "ونس" })));
  }
  async function sendTo(id: string) {
    if (!me) return;
    const { error } = await sendDm({ sender_id: me, recipient_id: id, body: `شوف القصة دي على ونس: ${link}` });
    Alert.alert(error ? "الإرسال فشل" : "اتبعتت", error ? errorMessage(error) : "القصة وصلت في الونسة.");
  }
  async function asPost() {
    if (!me) return;
    const { error } = await supabase.from("posts").insert({ author_id: me, body: story.caption ? `مشاركة من قصة: ${story.caption}` : "مشاركة من قصة", media_url: story.mediaUrl, media_type: story.mediaType === "audio" ? null : story.mediaType });
    Alert.alert(error ? "النشر فشل" : "اتنشرت", error ? errorMessage(error) : "القصة بقت منشور على صفحتك.");
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.emojis}>
        {REACTIONS.map((r) => (
          <Pressable key={r.value} onPress={() => void react(r.value)} style={[styles.emo, mine === r.value && styles.emoOn]} accessibilityLabel={`تفاعل ${r.label}`}>
            <View style={{ width: 24, height: 24, alignItems: "center", justifyContent: "center" }}>
              <AppIcon name={r.icon} size={22} />
            </View>
          </Pressable>
        ))}
        {counts > 0 && <Text style={styles.count}>{counts}</Text>}
        {canComment && (
          <Pressable onPress={() => setCOpen(true)} style={styles.ic} accessibilityLabel="التعليقات">
            <Ionicons name="chatbubble-outline" size={20} color="#fff" />{cmts.length > 0 && <Text style={styles.count}>{cmts.length}</Text>}
          </Pressable>
        )}
        <Pressable onPress={() => void openShare()} style={styles.ic} accessibilityLabel="مشاركة القصة">
          <Ionicons name="paper-plane-outline" size={20} color="#fff" />
        </Pressable>
      </View>
      {isOwner && story.kind === "home" && (
        <Pressable onPress={() => { void loadViewers(); setVOpen(true); }} style={styles.viewersBtn} accessibilityLabel="المشاهدون">
          <Ionicons name="eye-outline" size={18} color="#fff" />{vCount > 0 && <Text style={styles.count}>{vCount}</Text>}
        </Pressable>
      )}
      {!isOwner && (
        <KeyboardStickyView offset={{ closed: 0, opened: 0 }} enabled={stickyOn}>
        <View style={[styles.replyRow, selfLift && rowLift > 0 ? { marginBottom: rowLift } : null]}>
          <TextInput value={reply} onChangeText={setReply} onFocus={armKeyboardFallback} onBlur={() => reportKeyboardSnapshot("closed")} placeholder="ابعت رد في الونسة..." placeholderTextColor="#bbb" style={styles.input} onSubmitEditing={() => void sendReply()} />
          <Pressable onPress={() => void sendReply()} style={styles.send} accessibilityLabel="ابعت الرد"><Ionicons name="send" size={16} color={colors.ink} /></Pressable>
        </View>
        </KeyboardStickyView>
      )}
      <Modal visible={vOpen} transparent animationType="slide" onRequestClose={() => setVOpen(false)}>
        <View style={styles.sheetBack}><View style={styles.sheet}>
          <View style={styles.sheetHead}><Text style={styles.sheetTitle}>{"المشاهدون"} {vCount}</Text><Pressable onPress={() => setVOpen(false)}><Ionicons name="close" size={22} color={colors.text} /></Pressable></View>
          <FlatList data={viewers} keyExtractor={(v) => v.id} style={{ maxHeight: 320 }} ListEmptyComponent={<Text style={styles.empty}>محدش شاف القصة لسه</Text>}
            renderItem={({ item }) => (
              <View style={styles.cmt}>
                <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 10, flexShrink: 1 }}>
                  <Avatar initial={(item.name.replace(/^@/, "")[0] ?? "؟")} color={colors.surface3} size={36} userId={item.id} />
                  <Text style={styles.cmtText}>{item.name}</Text>
                </View>
                {item.follows === false && <Text style={styles.notFollow}>مش متابع</Text>}
              </View>
            )} />
        </View></View>
      </Modal>
      <Modal visible={cOpen} transparent animationType="slide" onRequestClose={() => setCOpen(false)}>
        <View style={[styles.sheetBack, { paddingBottom: lift }]}><View style={styles.sheet}>
          <View style={styles.sheetHead}><Text style={styles.sheetTitle}>تعليقات القصة</Text><Pressable onPress={() => setCOpen(false)}><Ionicons name="close" size={22} color={colors.text} /></Pressable></View>
          <FlatList data={cmts} keyExtractor={(c) => c.id} style={{ maxHeight: 280 }} ListEmptyComponent={<Text style={styles.empty}>مفيش تعليقات لسه</Text>}
            renderItem={({ item }) => (
              <View style={styles.cmt}>
                <Text style={styles.cmtText}><Text style={{ fontWeight: "800" }}>{item.profiles?.display_name || item.profiles?.username || "ونس"}  </Text>{item.body}</Text>
                {(item.user_id === me || isOwner) && <Pressable onPress={() => void delComment(item.id)}><Text style={styles.del}>امسح</Text></Pressable>}
              </View>
            )} />
          <View style={styles.replyRow}>
            <TextInput value={text} onChangeText={setText} onFocus={armKeyboardFallback} onBlur={() => reportKeyboardSnapshot("closed")} placeholder="اكتب تعليق" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.text, borderColor: colors.border }]} />
            <Pressable onPress={() => void addComment()} style={styles.send} accessibilityLabel="ابعت التعليق"><Ionicons name="send" size={16} color={colors.ink} /></Pressable>
          </View>
        </View></View>
      </Modal>
      <Modal visible={sOpen} transparent animationType="slide" onRequestClose={() => setSOpen(false)}>
        <View style={[styles.sheetBack, { paddingBottom: lift }]}><View style={styles.sheet}>
          <View style={styles.sheetHead}><Text style={styles.sheetTitle}>شارك القصة</Text><Pressable onPress={() => setSOpen(false)}><Ionicons name="close" size={22} color={colors.text} /></Pressable></View>
          <Pressable style={styles.shareRow} onPress={() => void shareWanas({ message: link })}><Ionicons name="link-outline" size={20} color={colors.goldText} /><Text style={styles.cmtText}>انسخ/شارك الرابط</Text></Pressable>
          <Pressable style={styles.shareRow} onPress={() => void asPost()}><Ionicons name="newspaper-outline" size={20} color={colors.goldText} /><Text style={styles.cmtText}>انشرها كمنشور على صفحتي</Text></Pressable>
          <Text style={styles.sheetTitle}>ابعتها لصاحب في الونسة</Text>
          {friends.length === 0 && <Text style={styles.empty}>مفيش أصدقاء تبعتلهم لسه</Text>}
          {friends.map((f) => (<Pressable key={f.id} style={styles.shareRow} onPress={() => void sendTo(f.id)}><Ionicons name="person-outline" size={20} color={colors.goldText} /><Text style={styles.cmtText}>{f.name}</Text></Pressable>))}
        </View></View>
      </Modal>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  wrap: { width: "100%", gap: 8 },
  emojis: { flexDirection: "row-reverse", alignItems: "center", gap: 6, justifyContent: "center" },
  emo: { padding: 4, borderRadius: 14 }, emoOn: { backgroundColor: "rgba(255,255,255,0.25)" },
  viewersBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 6, alignSelf: "center", backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 },
  count: { color: "#fff", fontSize: 12 }, ic: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 4 },
  replyRow: { flexDirection: "row-reverse", gap: 8, alignItems: "center" },
  input: { flex: 1, borderWidth: 1, borderColor: "#777", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, color: "#fff", textAlign: "right" },
  send: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  sheetBack: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 10 },
  sheetHead: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center" },
  sheetTitle: { color: colors.text, fontWeight: "800", textAlign: "right" },
  cmt: { flexDirection: "row-reverse", justifyContent: "space-between", paddingVertical: 6, gap: 8 },
  notFollow: { color: "rgba(255,255,255,0.55)", fontSize: 10.5, marginTop: 2 },
  cmtText: { color: colors.text, textAlign: "right", flexShrink: 1 }, del: { color: colors.red, fontSize: 11 },
  empty: { color: colors.muted, textAlign: "center", padding: 12 },
  shareRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingVertical: 10 },
}));
