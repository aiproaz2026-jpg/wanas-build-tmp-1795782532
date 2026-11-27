import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { colors } from "@/constants/wanas";
import { GoldFill } from "@/components/gold-fill";

/** صورة شخصية بحلقة قصة: ذهبية = قصة جديدة، رمادية = اتشافت، من غير حلقة = مفيش قصة. */
export function AvatarRing({ uri, name, size = 48, story = "none" }: { uri?: string | null; name?: string | null; size?: number; story?: "none" | "new" | "seen" }) {
  const ring = story === "none" ? 0 : 2.5;
  const inner = size - ring * 2;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", overflow: "hidden", backgroundColor: story === "seen" ? colors.border : "transparent" }}>
      {story === "new" && <GoldFill />}
      <View style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center", overflow: "hidden", borderWidth: story === "none" ? 0 : 2, borderColor: colors.background }}>
        {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} /> : <Text style={{ color: colors.text, fontFamily: "Cairo_700Bold", fontSize: size * 0.38 }}>{(name ?? "?").trim().charAt(0)}</Text>}
      </View>
    </View>
  );
}
