import React, { useEffect, useState } from "react";
import { IText } from "@/components/app-icon";
import { Alert, Modal, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAudioRecorder, useAudioRecorderState, requestRecordingPermissionsAsync, RecordingPresets, setAudioModeAsync } from "expo-audio";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { uploadWithProgress } from "@/lib/upload";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { themedStyles } from "@/lib/theme-runtime";

import { friendlyError } from "@/lib/error-text";
/** تعليق صوتي سريع من أيقونة التعليق (ضغطة طويلة) من غير ما تفتح المنشور. أقصى مدة 60 ثانية. */
export function QuickVoiceComment({ visible, postId, onClose, onSent }: { visible: boolean; postId: string; onClose: () => void; onSent?: () => void }) {
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 250);
  const [rec, setRec] = useState(false);
  const [sending, setSending] = useState(false);
  const secs = Math.floor((state.durationMillis ?? 0) / 1000);

  useEffect(() => { if (!visible && rec) void cancel(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [visible]);
  useEffect(() => { if (rec && secs >= 60) void finish(true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [secs, rec]);

  async function start() {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) { Alert.alert("الميكروفون مقفول", "اسمح بالوصول للميكروفون عشان تبعت تعليق صوتي."); return; }
    try { await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }); } catch { /* اختياري */ }
    await recorder.prepareToRecordAsync();
    recorder.record();
    setRec(true);
  }
  async function cancel() { try { await recorder.stop(); } catch { /* مش بيسجل */ } setRec(false); onClose(); }
  async function finish(send: boolean) {
    try { await recorder.stop(); } catch { /* ok */ }
    setRec(false);
    const uri = recorder.uri;
    if (!send || !uri || secs < 1) { onClose(); return; }
    setSending(true);
    try {
      const { data } = await supabase.auth.getUser();
      const me = data.user?.id;
      if (!me) throw new Error("سجّل دخولك الأول");
      const path = await uploadWithProgress(me, { uri, name: `comment-${Date.now()}.m4a`, mime: "audio/mp4", kind: "audio" });
      const { error } = await supabase.from("comments").insert({ post_id: postId, author_id: me, audio_path: path });
      if (error) throw error;
      onSent?.();
      onClose();
    } catch (e) {
      { const pe = e as { message?: string; hint?: string }; Alert.alert("التعليق الصوتي مش اتبعت", pe?.message?.startsWith("comments_") && pe.hint ? pe.hint : friendlyError(e, "جرّب تاني")); }
    } finally { setSending(false); }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => void cancel()}>
      <Pressable style={s.back} onPress={() => void cancel()}>
        <Pressable style={[s.sheet, { paddingBottom: Math.max(20, insets.bottom + 8) }]} onPress={() => undefined}>
          <Text style={s.title}>تعليق صوتي</Text>
          <Text style={s.time}>{String(Math.floor(secs / 60)).padStart(2, "0")}:{String(secs % 60).padStart(2, "0")}</Text>
          <View style={s.row}>
            {!rec ? (
              <Pressable onPress={() => void start()} disabled={sending} style={s.mic}><Ionicons name="mic" size={30} color={colors.ink} /></Pressable>
            ) : (
              <>
                <Pressable onPress={() => void cancel()} style={[s.mic, { backgroundColor: colors.surface3 }]}><Ionicons name="trash-outline" size={26} color={colors.text} /></Pressable>
                <Pressable onPress={() => void finish(true)} disabled={sending} style={s.mic}><Ionicons name="send" size={26} color={colors.ink} /></Pressable>
              </>
            )}
          </View>
          <Text style={s.note}>{sending ? "بنبعت…" : rec ? "بتسجّل… اضغط إرسال أو سلة" : "اضغط الميكروفون وابدأ، أقصى مدة دقيقة."}</Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
const s = themedStyles(() => StyleSheet.create({
  back: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, gap: 12, alignItems: "center" },
  title: { color: colors.text, fontSize: 18, fontWeight: "800" },
  time: { color: colors.goldText, fontSize: 28, fontVariant: ["tabular-nums"] },
  row: { flexDirection: "row", gap: 24, alignItems: "center" },
  mic: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  note: { color: colors.muted, fontSize: 12, textAlign: "center" },
}));
