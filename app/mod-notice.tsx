import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Pressable } from "@/components/sound-pressable";
import { ScreenShell } from "@/components/wanas-ui";
import { ModNoticePanel } from "@/components/mod-notice";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

/** إشعار الإشراف للمستخدم: حالة الحظر + المحتوى المخفي + اعتراض. */
export default function ModNoticeScreen() {
  useThemeContext();
  const router = useRouter();
  return (
    <ScreenShell>
      <View style={s.top}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)"))} hitSlop={12}>
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <Text style={s.title}>مراجعة المحتوى</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }}>
        <ModNoticePanel />
        <Text style={s.note}>الفحص التلقائي بيشمل المنشورات واللقطات والكليبات بس. الرسايل الخاصة مش بتتفحص.</Text>
      </ScrollView>
    </ScreenShell>
  );
}
const s = themedStyles(() => StyleSheet.create({
  top: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_700Bold" },
  note: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 16, lineHeight: 17 },
}));
