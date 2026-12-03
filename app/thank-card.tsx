import React, { useCallback, useEffect, useState } from "react";
import { IText } from "@/components/app-icon";
import { View, Text, StyleSheet, ScrollView, TextInput, ActivityIndicator, Alert } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenShell, Header, Avatar } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { excludeTestAccounts } from "@/lib/ranking";
import { pickFile, type PickedMedia } from "@/lib/media";
import { VoiceNote } from "@/components/voice-note";
import { listThankCardsReceived, sendThankCard, type ThankCard } from "@/lib/excellence";
import { friendIds } from "@/lib/social";
import { AppIcon } from "@/components/app-icon";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { friendlyError } from "@/lib/error-text";
type PostMeta = { id: string; author_id: string; body: string | null; author_name: string | null };

/**
 * بطاقة شكر 💌 — القسم 34: بدل التفاعل العادي، كرت شكر صوتي قصير لصاحب المنشور،
 * مع صندوق «بطاقات الشكر اللي وصلتك».
 */
export default function ThankCardScreen() {
  useThemeContext();
  const { postId, recipientId } = useLocalSearchParams<{ postId?: string; recipientId?: string }>();
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [post, setPost] = useState<PostMeta | null>(null);
  const [message, setMessage] = useState("");
  const [audio, setAudio] = useState<PickedMedia | null>(null);
  const [sending, setSending] = useState(false);
  const [inbox, setInbox] = useState<ThankCard[]>([]);
  const [picker, setPicker] = useState(false);
  const [people, setPeople] = useState<{ id: string; name: string; username: string | null }[]>([]);
  const [pq, setPq] = useState("");
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const [design, setDesign] = useState("gold");
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id ?? null;
    setUserId(uid);
    if (!uid) {
      setLoading(false);
      return;
    }
    try {
      if (postId) {
        const { data } = await supabase
          .from("posts")
          .select("id, author_id, body, profiles:author_id(display_name, username)")
          .eq("id", postId)
          .maybeSingle();
        if (data) {
          const author = Array.isArray(data.profiles) ? data.profiles[0] : data.profiles;
          setPost({
            id: data.id,
            author_id: data.author_id,
            body: data.body,
            author_name: author?.display_name ?? author?.username ?? null,
          });
        }
      }
      const received = await listThankCardsReceived(uid);
      setInbox(received);
    } catch (error) {
      Alert.alert("مشكلة في التحميل", friendlyError(error, ""));
    } finally {
      setLoading(false);
    }
  }, [postId]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (active) await load();
    })();
    return () => {
      active = false;
    };
  }, [load]);

  useEffect(() => {
    void AsyncStorage.getItem("wanas.thank.saved").then((r) => {
      if (!r) return;
      try { setSavedIds(JSON.parse(r) as string[]); } catch { /* تجاهل */ }
    });
  }, []);

  const loadPeople = useCallback(async () => {
    try {
      const ids = userId ? await friendIds(userId) : [];
      if (ids.length) {
        const { data } = await supabase.from("profiles").select("id, username, display_name").in("id", ids).limit(200);
        setPeople(((data ?? []) as { id: string; username: string | null; display_name: string | null }[]).map((r) => ({ id: r.id, name: r.display_name ?? r.username ?? "صاحبك", username: r.username })));
      } else setPeople([]);
    } catch { setPeople([]); }
  }, [userId]);

  const searchPeople = useCallback(async (term: string) => {
    const t = term.trim();
    if (t.length < 2) { await loadPeople(); return; }
    const { data } = await excludeTestAccounts(supabase.from("profiles").select("id, username, display_name").or(`username.ilike.%${t}%,display_name.ilike.%${t}%`)).limit(20);
    setPeople(((data ?? []) as { id: string; username: string | null; display_name: string | null }[]).map((r) => ({ id: r.id, name: r.display_name ?? r.username ?? "صاحبك", username: r.username })));
  }, [loadPeople]);

  const saveCard = async (card: ThankCard) => {
    const next = Array.from(new Set([...savedIds, card.id]));
    setSavedIds(next);
    await AsyncStorage.setItem("wanas.thank.saved", JSON.stringify(next)).catch(() => undefined);
    Alert.alert("اتحفظت", "البطاقة بقت في المحفوظات.");
  };

  const attachVoice = async () => {
    const picked = await pickFile();
    if (!picked) return;
    if (!picked.mime.startsWith("audio")) {
      Alert.alert("اختار ملف صوتي", "الكرت الصوتي بياخد تسجيل صوتي (mp3/m4a/ogg).");
      return;
    }
    setAudio(picked);
  };

  const send = async () => {
    const recipient = post?.author_id ?? target?.id ?? null;
    const recipientName = post?.author_name ?? target?.name ?? null;
    if (!userId || !recipient) return;
    if (!message.trim() && !audio) {
      Alert.alert("الكرت فاضي", "اكتب كلمة شكر أو سجّل صوتك");
      return;
    }
    if (userId === recipient) {
      Alert.alert("ده حسابك", "بطاقة الشكر لحد تاني");
      return;
    }
    setSending(true);
    try {
      await sendThankCard({
        senderId: userId,
        recipientId: recipient,
        postId: post?.id ?? null,
        message,
        audio,
        stampId: design,
        seconds: audio ? 30 : undefined,
      });
      setMessage("");
      setAudio(null);
      Alert.alert("وصلت بطاقتك", `وصلت لـ${recipientName ?? "صاحبك"} — هيشوفها في «بطاقات وصلتك» ومعاها إشعار.`);
      if (!post) { setTarget(null); setPicker(false); } else router.back();
      await load();
    } catch (error) {
      Alert.alert("محصلش إرسال", friendlyError(error, ""));
    } finally {
      setSending(false);
    }
  };

  return (
    <ScreenShell>
      <Header title="بطاقة شكر" />
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {!postId && !target && (
          <>
            <Pressable style={styles.bigSend} onPress={() => { setPicker(true); void loadPeople(); }} accessibilityRole="button" accessibilityLabel="ابعت بطاقة شكر">
              <AppIcon name="gift" size={26} />
              <Text style={styles.bigSendText}>ابعت بطاقة شكر</Text>
              <Text style={styles.bigSendSub}>اختار صاحبك، اختار شكل البطاقة، واكتب كلمة حلوة</Text>
            </Pressable>
            {picker && (
              <View style={styles.pickerBox}>
                <TextInput
                  value={pq}
                  onChangeText={(v) => { setPq(v); void searchPeople(v); }}
                  placeholder="دوّر باسم أو يوزر…"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  textAlign="right"
                />
                {people.length === 0 && <Text style={styles.empty}>مفيش حد بالاسم ده. جرّب اليوزر.</Text>}
                {people.map((person) => (
                  <Pressable key={person.id} style={styles.personRow} onPress={() => { setTarget({ id: person.id, name: person.name }); setPicker(false); }} accessibilityLabel={`ابعت لـ${person.name}`}>
                    <Avatar initial={person.name.slice(0, 1)} color={colors.surface3} size={32} userId={person.id} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.receivedName}>{person.name}</Text>
                      {!!person.username && <Text style={styles.receivedDate}>@{person.username}</Text>}
                    </View>
                    <Ionicons name="chevron-back" size={16} color={colors.muted} />
                  </Pressable>
                ))}
              </View>
            )}
          </>
        )}

        {target && !post && (
          <View style={styles.postPreview}>
            <Text style={styles.previewLabel}>بطاقة شكر لـ</Text>
            <Text style={styles.previewAuthor}>{target.name}</Text>
            <Pressable onPress={() => setTarget(null)} hitSlop={8}><Text style={styles.remove}>غيّر الشخص</Text></Pressable>
          </View>
        )}

        {(target || (postId && post)) && (
          <View style={styles.designRow}>
            {[
              { key: "gold", label: "ذهبي", color: "#F2C85B" },
              { key: "rose", label: "وردي", color: "#E58FA8" },
              { key: "green", label: "أخضر", color: "#7FB77E" },
              { key: "sky", label: "سماوي", color: "#7FA9D6" },
            ].map((d) => (
              <Pressable key={d.key} onPress={() => setDesign(d.key)} style={[styles.designChip, { backgroundColor: d.color }, design === d.key && styles.designChipOn]} accessibilityLabel={`شكل ${d.label}`}>
                <Text style={styles.designText}>{d.label}</Text>
              </Pressable>
            ))}
          </View>
        )}

        {postId && post ? (
          <>
            <View style={styles.postPreview}>
              <Text style={styles.previewLabel}>لكرت شكر لـ</Text>
              <Text style={styles.previewAuthor}>{post.author_name ?? "صاحب المنشور"}</Text>
              {post.body ? (
                <Text style={styles.previewBody} numberOfLines={3}>
                  {post.body}
                </Text>
              ) : null}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>اكتب شكرك</Text>
              <TextInput
                value={message}
                onChangeText={setMessage}
                placeholder="شكرًا على الكلام الجميل ده…"
                placeholderTextColor={colors.muted}
                style={styles.input}
                multiline
                maxLength={200}
                textAlign="right"
              />
              <View style={styles.row}>
                <Pressable style={styles.voiceBtn} onPress={attachVoice}>
                  <Ionicons name={audio ? "checkmark-circle" : "mic"} size={16} color={colors.ink} />
                  <Text style={styles.voiceText}>{audio ? "صوت جاهز" : "شكر صوتي قصير"}</Text>
                </Pressable>
                {audio && (
                  <Pressable onPress={() => setAudio(null)}>
                    <Text style={styles.remove}>شيل الصوت</Text>
                  </Pressable>
                )}
              </View>
              <Pressable style={[styles.sendBtn, sending && { opacity: 0.6 }]} onPress={send} disabled={sending}>
                {sending ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.sendText}>ابعت البطاقة</Text>}
              </Pressable>
            </View>
          </>
        ) : postId && !loading ? (
          <Text style={styles.empty}>المنشور ده مش متاح أو اتحذف.</Text>
        ) : null}

        {!postId && recipientId ? <Text style={styles.empty}>اختار منشور من الموجز عشان تبعت بطاقة شكر.</Text> : null}

        <Text style={styles.sectionTitle}>بطاقات وصلتك ({inbox.length})</Text>
        {loading ? (
          <ActivityIndicator color={colors.goldText} />
        ) : inbox.length === 0 ? (
          <Text style={styles.empty}>لسه مفيش بطاقات وصلتك. لما حد يبعتلك بطاقة شكر هتلاقيها هنا — وانت كمان تقدر تبعت لحد من بروفايله أو من الزرار فوق.</Text>
        ) : (
          inbox.map((card) => (
            <View key={card.id} style={styles.receivedCard}>
              <View style={styles.receivedTop}>
                <View style={styles.anonBadge}><AppIcon name="gift" size={20} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.receivedName}>بطاقة شكر من شخص</Text>
                  <Text style={styles.receivedDate}>{new Date(card.created_at).toLocaleDateString("ar-EG-u-nu-latn")}</Text>
                </View>
              </View>
              {card.message ? <Text style={styles.receivedMessage}>{card.message}</Text> : null}
              {card.audio_url ? <VoiceNote path={card.audio_url} label="شكر صوتي" /> : null}
              <View style={styles.cardActions}>
                <Pressable style={styles.miniBtn} onPress={() => void saveCard(card)} accessibilityLabel="احفظ البطاقة">
                  <Ionicons name={savedIds.includes(card.id) ? "bookmark" : "bookmark-outline"} size={14} color={colors.goldText} />
                  <Text style={styles.miniText}>{savedIds.includes(card.id) ? "محفوظة" : "حفظ"}</Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  body: { padding: 16, paddingBottom: 40, gap: 12 },
  bigSend: { backgroundColor: colors.gold, borderRadius: 22, paddingVertical: 18, paddingHorizontal: 16, alignItems: "center", gap: 6 },
  bigSendText: { color: colors.ink, fontSize: 17, fontFamily: "Cairo_700Bold" },
  bigSendSub: { color: colors.ink, fontSize: 11.5, opacity: 0.75, textAlign: "center" },
  pickerBox: { backgroundColor: colors.surface, borderRadius: 18, padding: 12, gap: 8, borderWidth: 1, borderColor: colors.border },
  personRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingVertical: 8 },
  designRow: { flexDirection: "row-reverse", gap: 8 },
  designChip: { flex: 1, borderRadius: 999, paddingVertical: 9, alignItems: "center", borderWidth: 2, borderColor: "transparent" },
  designChipOn: { borderColor: colors.text },
  designText: { color: "#1B1206", fontSize: 12, fontFamily: "Cairo_700Bold" },
  anonBadge: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  cardActions: { flexDirection: "row-reverse", gap: 8, marginTop: 4 },
  miniBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.surface2 },
  miniText: { color: colors.goldText, fontSize: 11.5 },
  postPreview: { backgroundColor: colors.surface, borderRadius: 18, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 4 },
  previewLabel: { color: colors.muted, fontSize: 11, textAlign: "right" },
  previewAuthor: { color: colors.goldText, fontSize: 15, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  previewBody: { color: colors.text, fontSize: 12.5, textAlign: "right", lineHeight: 19 },
  card: { backgroundColor: colors.surface, borderRadius: 24, padding: 14, gap: 10, borderWidth: 1, borderColor: colors.border },
  cardTitle: { color: colors.text, fontSize: 15, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  input: { backgroundColor: colors.surface2, borderRadius: 12, padding: 12, color: colors.text, fontSize: 13, minHeight: 80, textAlignVertical: "top" },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  voiceBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 9 },
  voiceText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 12 },
  remove: { color: colors.muted, fontSize: 12 },
  sendBtn: { backgroundColor: colors.gold, borderRadius: 999, paddingVertical: 12, alignItems: "center" },
  sendText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 13.5 },
  sectionTitle: { color: colors.text, fontSize: 22, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right", marginTop: 8 },
  empty: { color: colors.muted, fontSize: 12.5, textAlign: "center", marginTop: 12, lineHeight: 20 },
  receivedCard: { backgroundColor: "#F2C85B0D", borderRadius: 16, padding: 12, gap: 8, borderWidth: 1, borderColor: "#F2C85B44" },
  receivedTop: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  receivedName: { color: colors.text, fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  receivedDate: { color: colors.muted, fontSize: 10, textAlign: "right" },
  receivedMessage: { color: colors.text, fontSize: 16, textAlign: "right", lineHeight: 20 },
})));
