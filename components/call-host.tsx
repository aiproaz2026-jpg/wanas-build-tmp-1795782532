import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { JitsiRoom } from "@/components/jitsi-room";
import { colors } from "@/constants/wanas";
import { endActiveCall, setCallMinimized, useActiveCall } from "@/lib/active-call";

/**
 * مضيف المكالمة العالمي: الغرفة (WebView) بتفضل متركّبة طول المكالمة، فلما تصغّرها
 * بتتحول لنافذة عائمة صغيرة فوق التطبيق والصوت مكمّل — من غير ما المكالمة تتقطع.
 */
export function CallHost() {
  const call = useActiveCall();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [seconds, setSeconds] = useState(0);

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
        <JitsiRoom kind={call.kind ?? "call"} id={call.room} displayName={call.name} video={call.video} onClose={endActiveCall} />
      </View>
      {call.minimized ? (
        <Pressable style={styles.miniOverlay} onPress={() => setCallMinimized(false)} accessibilityLabel="رجّع المكالمة بحجم كامل">
          <Text style={styles.miniName} numberOfLines={1}>{call.name}</Text>
          <Text style={styles.miniTime}>{mm}:{ss}</Text>
          <View style={styles.miniRow}>
            <Ionicons name="expand-outline" size={18} color="#fff" />
            <Pressable onPress={endActiveCall} hitSlop={8} style={styles.hang} accessibilityLabel="إنهاء">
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

const styles = StyleSheet.create({
  host: { position: "absolute", overflow: "hidden", backgroundColor: "#000", zIndex: 9999, elevation: 30, borderWidth: 1, borderColor: colors.border },
  miniOverlay: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", gap: 6, padding: 8 },
  miniName: { color: "#fff", fontSize: 13, fontWeight: "bold" },
  miniTime: { color: "#F2C85B", fontSize: 13 },
  miniRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  hang: { width: 34, height: 34, borderRadius: 17, backgroundColor: "#ED5565", alignItems: "center", justifyContent: "center" },
  minBtn: { position: "absolute", left: 12, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.6)" },
  minText: { color: "#fff", fontSize: 12 },
});
