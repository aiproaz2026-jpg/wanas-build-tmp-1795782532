import { useMediaVersion } from "@/lib/media";
import React, { useEffect, useState } from "react";
import { DrawnIcon } from "@/components/premium-ui";
import { IText } from "@/components/app-icon";
import { View, Text, StyleSheet, TextInput, ScrollView, Alert, ActivityIndicator } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAudioRecorder, useAudioRecorderState, useAudioPlayer, requestRecordingPermissionsAsync, RecordingPresets } from "expo-audio";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { uploadWithProgress } from "@/lib/upload";
import { publicMediaUrl } from "@/lib/media";
import { errorMessage } from "@/lib/errors";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

type Vis = "all" | "followers" | "me";
const FIELDS: { k: "city" | "work" | "link_url"; label: string }[] = [
  { k: "city", label: "المدينة" },
  { k: "work", label: "الشغل" },
  { k: "link_url", label: "الرابط" },
];
const VIS: { k: Vis; label: string }[] = [{ k: "all", label: "الكل" }, { k: "followers", label: "المتابعين" }, { k: "me", label: "أنا بس" }];

/** بصمة صوتي (حتى 30 ثانية) + خصوصية كل حقل في البروفايل. */
export default function ProfileExtras() {
  useMediaVersion();
  useThemeContext();
  const router = useRouter();
  const [uid, setUid] = useState<string | null>(null);
  const [vals, setVals] = useState({ city: "", work: "", link_url: "" });
  const [priv, setPriv] = useState<Record<string, Vis>>({});
  const [voice, setVoice] = useState<string | null>(null);
  const [rec, setRec] = useState(false);
  const [busy, setBusy] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const st = useAudioRecorderState(recorder, 250);
  const player = useAudioPlayer(voice ? { uri: voice } : null);

  useEffect(() => {
    (async () => {
      const { data: a } = await supabase.auth.getUser();
      const id = a.user?.id; if (!id) return; setUid(id);
      const { data: pp } = await supabase.from("profile_private").select("city, work, link_url, privacy").eq("user_id", id).maybeSingle();
      if (pp) {
        setVals({ city: pp.city ?? "", work: pp.work ?? "", link_url: pp.link_url ?? "" });
        setPriv((pp.privacy as Record<string, Vis>) ?? {});
      }
      const { data } = await supabase.from("profiles").select("voice_path").eq("id", id).maybeSingle();
      if (data) setVoice(publicMediaUrl(data.voice_path));
    })();
  }, []);

  useEffect(() => { if (rec && (st.durationMillis ?? 0) >= 30000) void stop(); });

  async function start() {
    const p = await requestRecordingPermissionsAsync();
    if (!p.granted) { Alert.alert("محتاج إذن الميكروفون"); return; }
    await recorder.prepareToRecordAsync(); recorder.record(); setRec(true);
  }
  async function stop() {
    if (!rec) return;
    await recorder.stop(); setRec(false);
    const uri = recorder.uri; if (!uri || !uid) return;
    setBusy(true);
    try {
      const path = await uploadWithProgress(uid, { uri, name: `voice-${Date.now()}.m4a`, mime: "audio/mp4", kind: "audio" });
      const { error } = await supabase.from("profiles").update({ voice_path: path }).eq("id", uid);
      if (error) throw error;
      setVoice(publicMediaUrl(path));
    } catch (e) { Alert.alert("ما اتحفظش", errorMessage(e)); } finally { setBusy(false); }
  }
  async function removeVoice() {
    if (!uid) return;
    await supabase.from("profiles").update({ voice_path: null }).eq("id", uid); setVoice(null);
  }
  async function save() {
    if (!uid) return;
    setBusy(true);
    const { error } = await supabase.from("profile_private").upsert({
      user_id: uid, city: vals.city.trim() || null, work: vals.work.trim() || null, link_url: vals.link_url.trim() || null, privacy: priv,
    });
    setBusy(false);
    if (error) Alert.alert("ما اتحفظش", errorMessage(error)); else Alert.alert("اتحفظ", "تم تحديث بياناتك وخصوصيتها.");
  }

  return (
    <ScreenShell>
      <View style={s.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Ionicons name="arrow-forward" size={24} color={colors.text} /></Pressable>
        <Text style={s.title}>بصمة صوتي وخصوصية البيانات</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        <View style={s.card}>
          <Text style={s.h}>بصمة صوتي (30 ثانية بحد أقصى)</Text>
          {rec && <Text style={s.sub}>بسجّل… {Math.floor((st.durationMillis ?? 0) / 1000)} ث</Text>}
          <View style={s.row}>
            <Pressable style={s.btn} disabled={busy} onPress={rec ? stop : start}>
              <Text style={s.btnTx}>{rec ? "إيقاف وحفظ" : voice ? "سجّل من جديد" : "ابدأ التسجيل"}</Text>
            </Pressable>
            {!!voice && !rec && <Pressable style={s.btn2} onPress={() => { player.seekTo(0); player.play(); }}><Ionicons name="play" size={18} color={colors.text} /></Pressable>}
            {!!voice && !rec && <Pressable style={s.btn2} onPress={removeVoice}><DrawnIcon name="trash-outline" size={18} color={colors.red} /></Pressable>}
          </View>
        </View>
        <View style={s.card}>
          <Text style={s.h}>بيانات البروفايل ومين يشوفها</Text>
          {FIELDS.map((f) => (
            <View key={f.k} style={{ gap: 6 }}>
              <Text style={s.sub}>{f.label}</Text>
              <TextInput value={vals[f.k]} onChangeText={(t) => setVals((v) => ({ ...v, [f.k]: t }))} style={s.input} placeholderTextColor={colors.muted} placeholder={f.label} autoCapitalize="none" />
              <View style={s.row}>
                {VIS.map((v) => {
                  const on = (priv[f.k] ?? "all") === v.k;
                  return <Pressable key={v.k} onPress={() => setPriv((p) => ({ ...p, [f.k]: v.k }))} style={[s.chip, on && s.chipOn]}><Text style={[s.chipTx, on && { color: colors.ink }]}>{v.label}</Text></Pressable>;
                })}
              </View>
            </View>
          ))}
          <Pressable style={[s.btn, busy && { opacity: 0.5 }]} disabled={busy} onPress={save}>
            {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={s.btnTx}>حفظ</Text>}
          </Pressable>
        </View>
      </ScrollView>
    </ScreenShell>
  );
}

const s = themedStyles(() => StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  title: { color: colors.text, fontSize: 18, fontFamily: "Cairo_900Black" },
  card: { backgroundColor: colors.surface, borderRadius: 24, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.border },
  h: { color: colors.text, fontSize: 15, fontFamily: "Cairo_700Bold", textAlign: "right" },
  sub: { color: colors.muted, fontSize: 13, textAlign: "right" },
  row: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" },
  input: { backgroundColor: colors.surface2, borderRadius: 16, padding: 12, color: colors.text, borderWidth: 1, borderColor: colors.border, textAlign: "right" },
  btn: { backgroundColor: colors.gold, minHeight: 46, paddingHorizontal: 22, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  btnTx: { color: colors.ink, fontFamily: "Cairo_700Bold", fontSize: 14 },
  btn2: { minHeight: 46, minWidth: 46, borderRadius: 999, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  chipTx: { color: colors.text, fontSize: 12, fontFamily: "Cairo_700Bold" },
}));
