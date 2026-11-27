import React, { useState } from "react";
import { View, Text, StyleSheet, TextInput, ActivityIndicator, Alert, Switch } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { pickVideo, uploadMedia, type PickedMedia } from "@/lib/media";
import { errorMessage } from "@/lib/errors";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

/** حكاية للعامة — فيديو بس، بتظهر لأي حد في تبويب الفيديو، منفصلة تمامًا عن قصص الرئيسية. */
export default function NewPublicStory() {
  useThemeContext();
  const router = useRouter();
  const [media, setMedia] = useState<PickedMedia | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [allowComments, setAllowComments] = useState(true);

  async function choose() {
    const v = await pickVideo();
    if (v) setMedia(v);
  }

  async function publish() {
    if (busy) return;
    if (!media || !media.mime.startsWith("video")) {
      Alert.alert("محتاج فيديو", "حكايات العامة فيديو بس. اختار فيديو الأول.");
      return;
    }
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("محتاج تسجيل دخول");
      const path = await uploadMedia(uid, media);
      const { data, error } = await supabase.from("public_stories").insert({ user_id: uid, media_url: path, media_type: "video", caption: caption.trim() || null, allow_comments: allowComments }).select("id").single();
      if (error) throw error;
      const names = Array.from(new Set((caption.match(/@([\w\u0600-\u06FF.]+)/g) ?? []).map((m) => m.slice(1).toLowerCase())));
      if (names.length && data) {
        const { data: ppl } = await supabase.from("profiles").select("id, username").in("username", names);
        const targets = (ppl ?? []).filter((p) => p.id !== uid);
        if (targets.length) {
          await supabase.from("public_story_mentions").insert(targets.map((p) => ({ story_id: data.id, mentioned_user_id: p.id })));
          await supabase.from("notifications").insert(targets.map((p) => ({ recipient_id: p.id, actor_id: uid, kind: "mention", payload: { public_story: data.id, text: "ذكرك في حكاية للعامة" } }))).then(() => undefined, () => undefined);
        }
      }
      Alert.alert("اتنشرت", "حكايتك بقت للعامة لمدة 24 ساعة.");
      router.replace("/public-stories");
    } catch (e) {
      Alert.alert("النشر فشل", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenShell>
      <View style={styles.wrap}>
        <Text style={styles.title}>حكاية للعامة</Text>
        <Text style={styles.hint}>فيديو بس، وأي حد في ونس يقدر يشوفه لمدة 24 ساعة. مش بتظهر في قصص الرئيسية.</Text>
        <Pressable onPress={choose} style={styles.pick} accessibilityLabel="اختار فيديو">
          <Ionicons name={media ? "checkmark-circle" : "videocam-outline"} size={26} color={colors.goldText} />
          <Text style={styles.pickText}>{media ? "الفيديو جاهز، دوس لتغييره" : "اختار الفيديو"}</Text>
        </Pressable>
        <TextInput value={caption} onChangeText={setCaption} placeholder="اكتب كلمتين، وادّكر حد بـ @اسمه (اختياري)" placeholderTextColor={colors.muted} maxLength={140} style={styles.input} />
        <View style={styles.sw}>
          <Text style={styles.hint}>اسمح بالتعليقات</Text>
          <Switch value={allowComments} onValueChange={setAllowComments} trackColor={{ true: colors.gold, false: colors.border }} />
        </View>
        <Pressable onPress={publish} disabled={busy} style={[styles.btn, busy && { opacity: 0.6 }]} accessibilityLabel="انشر للعامة">
          {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.btnText}>انشر للعامة</Text>}
        </Pressable>
      </View>
    </ScreenShell>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  wrap: { padding: 18, gap: 14 },
  title: { color: colors.text, fontSize: 20, fontWeight: "800", textAlign: "right" },
  hint: { color: colors.muted, fontSize: 12.5, textAlign: "right", lineHeight: 20 },
  pick: { borderWidth: 1, borderColor: colors.border, borderStyle: "dashed", borderRadius: 18, paddingVertical: 34, alignItems: "center", gap: 8 },
  pickText: { color: colors.goldText, fontSize: 13 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 12, color: colors.text, textAlign: "right" },
  sw: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center" },
  btn: { backgroundColor: colors.gold, borderRadius: 16, paddingVertical: 14, alignItems: "center" },
  btnText: { color: colors.ink, fontWeight: "800", fontSize: 15 },
}));
