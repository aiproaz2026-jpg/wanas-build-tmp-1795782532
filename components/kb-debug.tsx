import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useKeyboardState } from "@/lib/keyboard-lift";

/** مؤقت للتشخيص: بيبان على الشاشة عشان نعرف القياس وصل ولا لأ من غير adb. */
export const KB_DEBUG = true;

export function KbDebug() {
  const s = useKeyboardState();
  if (!KB_DEBUG) return null;
  return (
    <View pointerEvents="none" style={styles.wrap}>
      <Text style={styles.tx}>{`kb=${s.raw} lift=${s.lift} sh=${s.shrink}`}</Text>
      <Text style={styles.tx}>{`i=${s.inset} k=${s.rn} a=${s.anim} w=${s.winH}`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", top: 46, alignSelf: "center", backgroundColor: "rgba(0,0,0,0.72)", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, zIndex: 9999, elevation: 30 },
  tx: { color: "#7CFF9B", fontSize: 11, fontVariant: ["tabular-nums"], textAlign: "center" },
});
