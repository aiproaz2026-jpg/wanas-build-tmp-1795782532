import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MajlisRoom } from "@/components/majlis-room";
import { VoiceCallRoom } from "@/components/voice-call-room";
import { VideoCallRoom } from "@/components/video-call-room";
import { colors } from "@/constants/wanas";
import { endActiveCall, setCallMinimized, useActiveCall } from "@/lib/active-call";
import { listenCalls, sendCallSignal } from "@/lib/calls";
import { stopCallAudio } from "@/lib/call-audio";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";

/**
 * مضيف المكالمة العالمي: الغرفة (WebView) بتفضل متركّبة طول المكالمة، فلما تصغّرها
 * بتتحول لنافذة عائمة صغيرة فوق التطبيق والصوت مكمّل — من غير ما المكالمة تتقطع.
 */
export function CallHost() {
  const call = useActiveCall();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [seconds, setSeconds] = useState(0);
  const [recording, setRecording] = useState(false);
  const [peerRecording, setPeerRecording] = useState(false);
  const channelRef = React.useRef<ReturnType<typeof supabase.channel> | null>(null);

  // مؤشر «بيتم التسجيل»: إعلان حقيقي في غرفة المكالمة — الطرفين بيشوفوه، ومفيش تسجيل خفي.
  useEffect(() => {
    if (!call?.room) return;
    const ch = supabase.channel(`wanas-call-room-${call.room}-${Date.now()}`);
    channelRef.current = ch;
    ch.on("broadcast", { event: "recording" }, ({ payload }) => {
      setPeerRecording(!!(payload as { on?: boolean })?.on);
    }).subscribe();
    return () => {
      channelRef.current = null;
      setRecording(false);
      setPeerRecording(false);
      void supabase.removeChannel(ch);
    };
  }, [call?.room]);

  // إنهاء المكالمة: نقفل الغرفة عندنا، نبلّغ الطرف التاني فورًا، ونفك صوت المكالمة
  // (قبل كده كان القفل بيقفل الشاشة بس، والطرف التاني يفضل مستني لحد ما الاتصال يقع لوحده).
  const endCall = React.useCallback(() => {
    const cur = call;
    if (cur?.peer && cur.self) void sendCallSignal(cur.peer, { type: "ended", from: cur.self });
    stopCallAudio();
    endActiveCall();
  }, [call]);

  // الطرف التاني قفل المكالمة: نقفلها عندنا كمان
  useEffect(() => {
    if (!call?.self || !call.peer) return;
    return listenCalls(call.self, (sig) => {
      if (sig.from !== call.peer) return;
      if (sig.type === "ended") {
        stopCallAudio();
        endActiveCall();
      }
    });
  }, [call?.self, call?.peer]);

  const toggleRecording = React.useCallback(() => {
    const next = !recording;
    setRecording(next);
    void channelRef.current?.send({ type: "broadcast", event: "recording", payload: { on: next } });
  }, [recording]);

  useEffect(() => {
    if (!call) return setSeconds(0);
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - call.startedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [call]);

  if (!call) return null;
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");

  const box = call.minimized
    ? { top: insets.top + 56, left: width - 142, width: 130, height: call.video ? 180 : 96, borderRadius: 18 }
    : { top: 0, left: 0, right: 0, bottom: 0, borderRadius: 0 };

  return (
    <View style={[styles.host, box]} pointerEvents="box-none" accessibilityViewIsModal={!call.minimized}>
      <View style={{ flex: 1, opacity: call.video || !call.minimized ? 1 : 0 }}>
        {call.kind === "council"
          ? <MajlisRoom kind="council" id={call.room} displayName={call.name} video={call.video} onClose={endCall} />
          : call.video
            ? <VideoCallRoom id={call.room} displayName={call.name} onClose={endCall} />
            : <VoiceCallRoom id={call.room} displayName={call.name} onClose={endCall} />}
      </View>
      {(recording || peerRecording) && (
        <View style={[styles.recBanner, { top: insets.top + (call.minimized ? 4 : 56) }]} pointerEvents="none">
          <View style={styles.recDot} />
          <Text style={styles.recText}>{recording ? "انت بتسجّل المكالمة" : "الطرف التاني بيسجّل"}</Text>
        </View>
      )}
      {!call.minimized && (
        <Pressable
          onPress={toggleRecording}
          style={[styles.recBtn, { top: insets.top + 8 }, recording && styles.recBtnOn]}
          accessibilityLabel={recording ? "وقّف إعلان التسجيل" : "اعلن إنك بتسجّل المكالمة"}
        >
          <Ionicons name={recording ? "radio-button-on" : "radio-button-off"} size={18} color="#fff" />
          <Text style={styles.minText}>{recording ? "بيتم التسجيل" : "سجّل"}</Text>
        </Pressable>
      )}
      {call.minimized ? (
        <Pressable style={styles.miniOverlay} onPress={() => setCallMinimized(false)} accessibilityLabel="رجّع المكالمة بحجم كامل">
          <Text style={styles.miniName} numberOfLines={1}>{call.name}</Text>
          <Text style={styles.miniTime}>{mm}:{ss}</Text>
          <View style={styles.miniRow}>
            <Ionicons name="expand-outline" size={18} color="#fff" />
            <Pressable onPress={endCall} hitSlop={8} style={styles.hang} accessibilityLabel="إنهاء">
              <Ionicons name="call" size={16} color="#fff" style={{ transform: [{ rotate: "135deg" }] }} />
            </Pressable>
          </View>
        </Pressable>
      ) : (
        <Pressable onPress={() => setCallMinimized(true)} style={[styles.minBtn, { top: insets.top + 8 }]} accessibilityLabel="صغّر المكالمة">
          <Ionicons name="contract-outline" size={20} color="#fff" />
          <Text style={styles.minText}>تصغير</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  host: { position: "absolute", overflow: "hidden", backgroundColor: "#000", zIndex: 9999, elevation: 30, borderWidth: 1, borderColor: colors.border },
  miniOverlay: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", gap: 6, padding: 8 },
  miniName: { color: "#fff", fontSize: 13, fontWeight: "bold" },
  miniTime: { color: "#F2C85B", fontSize: 13 },
  miniRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  hang: { width: 34, height: 34, borderRadius: 17, backgroundColor: "#ED5565", alignItems: "center", justifyContent: "center" },
  minBtn: { position: "absolute", left: 12, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.6)" },
  minText: { color: "#fff", fontSize: 12 },
  recBtn: { position: "absolute", right: 12, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.6)" },
  recBtnOn: { backgroundColor: "#B3261E" },
  recBanner: { position: "absolute", alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: "rgba(179,38,30,0.92)", zIndex: 5 },
  recDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: "#fff" },
  recText: { color: "#fff", fontSize: 12, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
}));
