import React, { useEffect, useState } from "react";
import { Alert, Modal, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { friendIds } from "@/lib/social";
import { listMySquads } from "@/lib/excellence";
import { shareWanas } from "@/lib/share";
import { wanasShareText, wanasWebLink } from "@/lib/links";
import { errorMessage } from "@/lib/errors";
import { themedStyles } from "@/lib/theme-runtime";

export type ShareTarget = {
  kind: "post" | "story" | "public_story";
  id: string;
  authorName?: string | null;
  body?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
};
type Step = "menu" | "repost" | "friends" | "squads";
const AUD = [["public", "للجميع"], ["friends", "للأصدقاء"], ["private", "ليّا أنا بس"]] as const;

/** شاشة «شارك» على طريقة ونس: على صفحتي، قصتي، ونسة، الشلة، نسخ الرابط، وأخيرًا خيارات النظام. */
export function ShareSheet({ visible, target, onClose, onDone }: { visible: boolean; target: ShareTarget | null; onClose: () => void; onDone?: () => void }) {
  const [step, setStep] = useState<Step>("menu");
  const [caption, setCaption] = useState("");
  const [aud, setAud] = useState<(typeof AUD)[number][0]>("public");
  const [friends, setFriends] = useState<{ id: string; name: string }[]>([]);
  const [squads, setSquads] = useState<{ id: string; name: string; conversation_id: string }[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (visible) { setStep("menu"); setCaption(""); } }, [visible]);
  if (!target) return null;
  const path = target.kind === "post" ? `/post/${target.id}` : target.kind === "public_story" ? "/public-stories" : "/stories";
  const text = wanasShareText(path, target.body ?? undefined);

  async function me() { return (await supabase.auth.getUser()).data.user?.id ?? null; }
  function done(msg: string) { Alert.alert("تمّ", msg); onDone?.(); onClose(); }
  async function run(fn: () => Promise<void>) {
    if (busy) return; setBusy(true);
    try { await fn(); } catch (e) { Alert.alert("مشاركة ونس فشلت", errorMessage(e)); } finally { setBusy(false); }
  }
  const repost = () => run(async () => {
    const uid = await me(); if (!uid || !target) throw new Error("محتاج تسجيل دخول");
    const isPost = target.kind === "post";
    const row: Record<string, unknown> = isPost
      ? { author_id: uid, body: caption.trim() || null, audience: aud, music: { shared_post_id: target.id } }
      : { author_id: uid, body: caption.trim() || target.body || "مشاركة من قصة", audience: aud, media_url: target.mediaUrl, media_type: target.mediaType === "audio" ? null : target.mediaType };
    const { error } = await supabase.from("posts").insert(row);
    if (error) throw error;
    done("اتنشرت على صفحتك.");
  });
  const toStory = () => run(async () => {
    const uid = await me(); if (!uid || !target) throw new Error("محتاج تسجيل دخول");
    let url = target.mediaUrl ?? null, type = target.mediaType ?? null, cap = target.body ?? "";
    if (target.kind === "post" && !url) { const { data } = await supabase.from("posts").select("media_url, media_type, body").eq("id", target.id).maybeSingle(); url = data?.media_url ?? null; type = data?.media_type ?? null; cap = data?.body ?? ""; }
    if (!url || !type) throw new Error("القصة محتاجة صورة أو فيديو، والمنشور ده نص بس.");
    const { error } = await supabase.from("stories").insert({ user_id: uid, media_url: url, media_type: type, caption: (cap ?? "").slice(0, 140), audience: "friends", expires_at: new Date(Date.now() + 24 * 3600e3).toISOString() });
    if (error) throw error;
    done("اتحطت في قصتك لمدة 24 ساعة.");
  });
  async function openFriends() {
    setStep("friends"); const uid = await me(); if (!uid) return;
    const ids = await friendIds(uid); if (!ids.length) return setFriends([]);
    const { data } = await supabase.from("profiles").select("id, username, display_name").in("id", ids.slice(0, 60));
    setFriends((data ?? []).map((p) => ({ id: p.id, name: p.display_name || p.username || "ونس" })));
  }
  const sendFriend = (id: string) => run(async () => {
    const uid = await me(); if (!uid) return;
    const { error } = await supabase.from("direct_messages").insert({ sender_id: uid, recipient_id: id, body: text });
    if (error) throw error; done("اتبعتت في الونسة.");
  });
  async function openSquads() {
    setStep("squads"); const uid = await me(); if (!uid) return;
    const list = await listMySquads(uid);
    setSquads((list as unknown as { id: string; name: string; conversation_id: string }[]) ?? []);
  }
  const sendSquad = (s: { conversation_id: string }) => run(async () => {
    const uid = await me(); if (!uid) return;
    const { error } = await supabase.from("group_messages").insert({ conversation_id: s.conversation_id, sender_id: uid, body: text });
    if (error) throw error; done("اتبعتت في الشلة.");
  });
  async function copy() { await Clipboard.setStringAsync(wanasWebLink(path)); done("الرابط اتنسخ."); }

  const Row = ({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) => (
    <Pressable onPress={onPress} style={styles.row} accessibilityLabel={label}><Ionicons name={icon} size={22} color={colors.goldText} /><Text style={styles.rowText}>{label}</Text></Pressable>
  );
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.back} onPress={onClose}><Pressable style={styles.sheet} onPress={() => undefined}>
        <View style={styles.grab} />
        <View style={styles.head}>
          <Text style={styles.title}>{step === "menu" ? "شارك" : step === "repost" ? "شارك على صفحتي" : step === "friends" ? "ابعتها في الونسة" : "ابعتها للشلة"}</Text>
          {step !== "menu" && <Pressable onPress={() => setStep("menu")}><Ionicons name="arrow-forward" size={22} color={colors.text} /></Pressable>}
        </View>
        {step === "menu" && (<>
          <Row icon="person-circle-outline" label="شارك على صفحتي (منشور جديد)" onPress={() => setStep("repost")} />
          <Row icon="albums-outline" label="شارك في قصتي" onPress={() => void toStory()} />
          <Row icon="chatbubbles-outline" label="ابعتها لصاحب في الونسة" onPress={() => void openFriends()} />
          <Row icon="people-outline" label="ابعتها للشلة" onPress={() => void openSquads()} />
          <Row icon="link-outline" label="انسخ الرابط" onPress={() => void copy()} />
          <Row icon="share-social-outline" label="خيارات تانية" onPress={() => { void shareWanas({ message: text }); }} />
        </>)}
        {step === "repost" && (<View style={{ gap: 12 }}>
          <TextInput value={caption} onChangeText={setCaption} placeholder="قول حاجة عن المنشور ده..." placeholderTextColor={colors.muted} multiline style={styles.input} />
          <View style={styles.audRow}>{AUD.map(([k, l]) => (<Pressable key={k} onPress={() => setAud(k)} style={[styles.chip, aud === k && styles.chipOn]}><Text style={[styles.chipText, aud === k && { color: colors.ink }]}>{l}</Text></Pressable>))}</View>
          {target.kind === "post" && <View style={styles.orig}><Text style={styles.origName}>{target.authorName ?? "ونس"}</Text><Text numberOfLines={2} style={styles.origBody}>{target.body ?? "منشور"}</Text></View>}
          <Pressable onPress={() => void repost()} style={styles.go} accessibilityLabel="انشر"><Text style={styles.goText}>{busy ? "..." : "انشر"}</Text></Pressable>
        </View>)}
        {step === "friends" && <ScrollView style={{ maxHeight: 320 }}>{friends.length === 0 && <Text style={styles.empty}>مفيش أصدقاء لسه</Text>}{friends.map((f) => <Row key={f.id} icon="person-outline" label={f.name} onPress={() => void sendFriend(f.id)} />)}</ScrollView>}
        {step === "squads" && <ScrollView style={{ maxHeight: 320 }}>{squads.length === 0 && <Text style={styles.empty}>مفيش شلل لسه</Text>}{squads.map((s) => <Row key={s.id} icon="people-outline" label={s.name} onPress={() => void sendSquad(s)} />)}</ScrollView>}
      </Pressable></Pressable>
    </Modal>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  back: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 16, gap: 6, paddingBottom: 28 },
  grab: { alignSelf: "center", width: 44, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 6 },
  head: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  title: { color: colors.text, fontSize: 17, fontWeight: "800" },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingVertical: 12 },
  rowText: { color: colors.text, fontSize: 14.5, textAlign: "right", flex: 1 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 12, minHeight: 70, color: colors.text, textAlign: "right" },
  audRow: { flexDirection: "row-reverse", gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  chipOn: { backgroundColor: colors.gold, borderColor: colors.gold }, chipText: { color: colors.text, fontSize: 12 },
  orig: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 10, gap: 3 },
  origName: { color: colors.text, fontWeight: "800", textAlign: "right" }, origBody: { color: colors.muted, textAlign: "right" },
  go: { backgroundColor: colors.gold, borderRadius: 16, paddingVertical: 13, alignItems: "center" }, goText: { color: colors.ink, fontWeight: "800" },
  empty: { color: colors.muted, textAlign: "center", padding: 16 },
}));
