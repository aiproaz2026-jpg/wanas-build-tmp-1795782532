import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@/constants/wanas";
import { useGlobalUploads } from "@/lib/upload-global";
import { themedStyles } from "@/lib/theme-runtime";

/** شريط تقدم رفع عائم بالنسبة المئوية، بيظهر فوق أي شاشة طول ما فيه رفع شغال. */
export function UploadOverlay() {
  const ups = useGlobalUploads();
  const insets = useSafeAreaInsets();
  if (!ups.length) return null;
  const pct = Math.round(ups.reduce((a, b) => a + b.percent, 0) / ups.length);
  return (
    <View pointerEvents="none" style={[s.wrap, { top: insets.top + 6 }]}>
      <View style={s.card}>
        <Text style={s.tx}>{ups.length > 1 ? `بنرفع ${ups.length} ملفات` : "بنرفع الملف"} · {pct}%</Text>
        <View style={s.track}><View style={[s.fill, { width: `${pct}%` }]} /></View>
      </View>
    </View>
  );
}
const s = themedStyles(() => StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, alignItems: "center", zIndex: 9999 },
  card: { width: "86%", maxWidth: 360, backgroundColor: "#141416", borderRadius: 16, borderWidth: 1, borderColor: "#F2C85B66", paddingHorizontal: 14, paddingVertical: 10, gap: 6 },
  tx: { color: "#FFFFFF", fontSize: 12.5, fontWeight: "bold", textAlign: "right" },
  track: { height: 6, borderRadius: 3, backgroundColor: "#333", overflow: "hidden" },
  fill: { height: 6, backgroundColor: colors.gold },
}));
