import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Pressable } from "@/components/sound-pressable";
import { GradientFill } from "@/components/gradient-box";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";

const HOLES = [0, 1, 2, 3, 4, 5];

function Strip() {
  return (
    <View style={styles.strip} pointerEvents="none">
      {HOLES.map((h) => <View key={h} style={styles.hole} />)}
    </View>
  );
}

/** إطار قصة بشكل شريط فيلم: خطين تثقيب على الجنبين وشاشة في النص ونقطة تسجيل. كله مرسوم، من غير إيموجي. */
export function VideoStoryFrame({ name, uri, tint, tint2, onPress, label }: { name: string; uri?: string | null; tint: string; tint2: string; onPress: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.frame}>
      <View style={styles.screen}>
        <GradientFill colors={[tint, tint2]} angle={160} />
        {!!uri && <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
        <View style={styles.shade} />
        <View style={styles.rec} />
        <View style={styles.playRing}><Ionicons name="play" size={16} color="#fff" style={{ marginLeft: 2 }} /></View>
        <Text numberOfLines={1} style={styles.name}>{name}</Text>
      </View>
      <View style={[styles.stripWrap, { left: 0 }]}><Strip /></View>
      <View style={[styles.stripWrap, { right: 0 }]}><Strip /></View>
    </Pressable>
  );
}

/** بطاقة "قصتك": كاميرا فيديو صغيرة وعلامة زائد. */
export function AddStoryFrame({ onPress, label }: { onPress: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[styles.frame, styles.addFrame]}>
      <View style={styles.camBody}>
        <Ionicons name="videocam" size={34} color={colors.gold} />
        <View style={styles.plusBadge}><Ionicons name="add" size={16} color={colors.ink} /></View>
      </View>
      <Text style={styles.addName}>{label}</Text>
      <View style={[styles.stripWrap, { left: 0 }]}><Strip /></View>
      <View style={[styles.stripWrap, { right: 0 }]}><Strip /></View>
    </Pressable>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  frame: { width: 108, height: 150, borderRadius: 16, backgroundColor: "#15131c", borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  addFrame: { alignItems: "center", justifyContent: "center", backgroundColor: "#241845" },
  screen: { position: "absolute", top: 6, bottom: 6, left: 14, right: 14, borderRadius: 9, overflow: "hidden", justifyContent: "flex-end", padding: 6, backgroundColor: "#1d1b26" },
  shade: { position: "absolute", left: 0, right: 0, bottom: 0, height: "55%", backgroundColor: "rgba(0,0,0,0.4)" },
  rec: { position: "absolute", top: 7, right: 7, width: 8, height: 8, borderRadius: 4, backgroundColor: "#ff4d5e" },
  playRing: { position: "absolute", top: "32%", alignSelf: "center", width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.22)", borderWidth: 1, borderColor: "rgba(255,255,255,0.5)", alignItems: "center", justifyContent: "center" },
  name: { color: "#fff", fontSize: 12, fontFamily: "Cairo_700Bold", textAlign: "right" },
  stripWrap: { position: "absolute", top: 0, bottom: 0, width: 12, justifyContent: "center" },
  strip: { flex: 1, justifyContent: "space-evenly", alignItems: "center" },
  hole: { width: 6, height: 8, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.55)" },
  camBody: { width: 62, height: 62, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.08)", borderWidth: 1, borderColor: "rgba(255,255,255,0.18)", alignItems: "center", justifyContent: "center" },
  plusBadge: { position: "absolute", bottom: -6, right: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  addName: { color: "#fff", fontSize: 13, fontFamily: "Cairo_700Bold", marginTop: 14 },
}));
