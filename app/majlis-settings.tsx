import React from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { Pressable } from "@/components/sound-pressable";
import { DrawnIcon } from "@/components/premium-ui";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { useChatTheme, CHAT_THEMES } from "@/lib/chat-themes";
import { playSfx } from "@/lib/sfx";

/**
 * إعدادات المجالس — بتتفتح من ترس الهيدر في تبويب المجالس.
 * الثيم هنا هو نفسه ثيم الونسة (بيغيّر الرسائل والمحادثة والمجالس مع بعض).
 * إعدادات كل مجلس لوحده (سياسة الانضمام، الأسئلة، الوسوم، التصنيف) مكانها جوه المجلس نفسه زي ما هي.
 */
export default function MajlisSettingsScreen() {
  useThemeContext();
  const router = useRouter();
  const { themeId } = useChatTheme();
  const current = CHAT_THEMES[themeId];
  return (
    <ScreenShell>
      <Header title="إعدادات المجالس" />
      <ScrollView contentContainerStyle={styles.list}>
        <Text style={styles.section}>الشكل</Text>
        <Pressable style={styles.row} onPress={() => { playSfx("tab"); router.push("/chat-theme" as never); }} accessibilityRole="button" accessibilityLabel="ثيم المجالس">
          <DrawnIcon name="color-palette-outline" size={18} color={colors.text} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>ثيم المجالس</Text>
            <Text style={styles.rowHint}>الحالي: {current.name} — بيتغيّر للرسائل والمحادثة والمجالس مع بعض</Text>
          </View>
          <Ionicons name="chevron-back" size={17} color={colors.muted} />
        </Pressable>

        <Text style={styles.section}>إعدادات كل مجلس</Text>
        <View style={styles.info}>
          <Text style={styles.infoTx}>كل مجلس ليه إعداداته لوحده: سياسة الانضمام (الكل أو المتابعين)، الأسئلة، الوسوم، والتصنيف. بتتظبط وقت إنشاء المجلس أو من شاشة المجلس نفسه.</Text>
        </View>

        <Text style={styles.section}>اختصارات</Text>
        <Pressable style={styles.row} onPress={() => { playSfx("tab"); router.push("/squad" as never); }} accessibilityRole="button" accessibilityLabel="المجموعات">
          <DrawnIcon name="chatbubbles-outline" size={18} color={colors.text} />
          <View style={{ flex: 1 }}><Text style={styles.rowTitle}>المجموعات</Text><Text style={styles.rowHint}>الشلل والمجموعات اللي إنت فيها</Text></View>
          <Ionicons name="chevron-back" size={17} color={colors.muted} />
        </Pressable>
        <Pressable style={styles.row} onPress={() => { playSfx("tab"); router.push("/community-rules" as never); }} accessibilityRole="button" accessibilityLabel="قواعد المجتمع">
          <DrawnIcon name="shield-checkmark-outline" size={18} color={colors.text} />
          <View style={{ flex: 1 }}><Text style={styles.rowTitle}>قواعد المجتمع</Text><Text style={styles.rowHint}>اللي بيتطبق على المجالس والونسات</Text></View>
          <Ionicons name="chevron-back" size={17} color={colors.muted} />
        </Pressable>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  list: { padding: 16, paddingBottom: 40, gap: 10 },
  section: { color: colors.goldText, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right", marginTop: 6 },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 16, padding: 15, borderWidth: 1, borderColor: colors.border },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: "700", textAlign: "right" },
  rowHint: { color: colors.muted, fontSize: 11.5, textAlign: "right", marginTop: 3, lineHeight: 17 },
  info: { backgroundColor: colors.surface2, borderRadius: 14, padding: 13 },
  infoTx: { color: colors.muted, fontSize: 12, lineHeight: 20, textAlign: "right" },
})));
