import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Pressable } from "@/components/sound-pressable";
import { AppIcon } from "@/components/app-icon";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";

export const HIDDEN_TEXT = "المحتوى ده اتخبّى لحد مراجعة الإشراف";
export const isHiddenBody = (b?: string | null) => !!b && b.replace(/^[^\u0600-\u06FF]+/, "").startsWith(HIDDEN_TEXT);

/** إشعار «اتخبّى لحد المراجعة»: بيظهر مكان المحتوى اللي اتخبّى تلقائيًا. */
export function HiddenNotice() {
  const router = useRouter();
  return (
    <Pressable style={s.box} onPress={() => router.push("/community-rules")} accessibilityRole="button">
      <AppIcon name="shield" size={26} />
      <View style={{ flex: 1 }}>
        <Text style={s.t}>{HIDDEN_TEXT}</Text>
        <Text style={s.sub}>الفحص التلقائي بيشمل المحتوى العام بس. اعرف القواعد.</Text>
      </View>
    </Pressable>
  );
}
const s = themedStyles(() => StyleSheet.create({
  box: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  t: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 14, textAlign: "right" },
  sub: { color: colors.muted, fontFamily: "Cairo_400Regular", fontSize: 12, textAlign: "right" },
}));
