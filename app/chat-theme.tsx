import React from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { Pressable } from "@/components/sound-pressable";
import { DrawnIcon } from "@/components/premium-ui";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { CHAT_THEMES, CHAT_THEME_ORDER, useChatTheme } from "@/lib/chat-themes";
import { playSfx } from "@/lib/sfx";

/**
 * منتقي ثيم الونسة — بيغيّر شكل الرسائل والمحادثة والمجالس مع بعض.
 * مكانه من إعدادات الرسائل (مش شاشة جديدة في التبويبات).
 */
export default function ChatThemeScreen() {
  useThemeContext();
  const { themeId, setTheme } = useChatTheme();
  return (
    <ScreenShell>
      <Header title="ثيم الونسة" />
      <ScrollView contentContainerStyle={styles.list}>
        <Text style={styles.intro}>اختار شكل الونسة. الثيم بيتطبق على قايمة الرسائل والمحادثة والمجالس مع بعض، وبيتحفظ على جهازك.</Text>
        {CHAT_THEME_ORDER.map((id) => {
          const t = CHAT_THEMES[id];
          const active = id === themeId;
          return (
            <Pressable
              key={id}
              onPress={() => { playSfx("tab"); setTheme(id); }}
              style={[styles.card, { backgroundColor: t.bg, borderColor: active ? t.accent : t.border, borderWidth: active ? 2 : 1 }]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`ثيم ${t.name}`}
            >
              <View style={styles.head}>
                <View style={[styles.swatch, { backgroundColor: t.accent }]} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, { color: t.text }]}>{t.name}</Text>
                  <Text style={[styles.hint, { color: t.muted }]}>{t.hint}</Text>
                </View>
                {active ? <DrawnIcon name="checkmark-circle" size={22} color={t.accent} /> : <View style={{ width: 22 }} />}
              </View>
              <View style={styles.previewRow}>
                <View style={[styles.bubbleIn, { backgroundColor: t.bubbleIn, borderRadius: t.radius }]}>
                  <Text style={[styles.bubbleTx, { color: t.bubbleInText }]}>إزيك يا صاحبي</Text>
                </View>
                <View style={[styles.bubbleOut, { backgroundColor: t.bubbleOut, borderRadius: t.radius }]}>
                  <Text style={[styles.bubbleTx, { color: t.bubbleOutText }]}>الحمد لله تمام</Text>
                </View>
              </View>
              <View style={styles.previewList}>
                <View style={[styles.miniAvatar, { backgroundColor: t.accent }]} />
                <View style={{ flex: 1, gap: 5 }}>
                  <View style={[styles.miniLine, { backgroundColor: t.text, width: "52%" }]} />
                  <View style={[styles.miniLine, { backgroundColor: t.muted, width: "76%" }]} />
                </View>
                <View style={[styles.miniPill, { backgroundColor: t.accent }]} />
              </View>
            </Pressable>
          );
        })}
        <Text style={styles.foot}>الثيم الافتراضي «ونس الذهبي» هو تصميمك الأساسي. الباقي اختياري ومجاني بالكامل.</Text>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  list: { padding: 16, paddingBottom: 40, gap: 12 },
  intro: { color: colors.muted, fontSize: 12.5, lineHeight: 20, textAlign: "right" },
  card: { borderRadius: 20, padding: 14, gap: 10 },
  head: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  swatch: { width: 26, height: 26, borderRadius: 13 },
  name: { fontSize: 15, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  hint: { fontSize: 11.5, marginTop: 2, textAlign: "right" },
  previewRow: { flexDirection: "row-reverse", justifyContent: "space-between", gap: 8 },
  bubbleIn: { paddingHorizontal: 12, paddingVertical: 8, maxWidth: "48%" },
  bubbleOut: { paddingHorizontal: 12, paddingVertical: 8, maxWidth: "48%" },
  bubbleTx: { fontSize: 12, fontFamily: "Cairo_600SemiBold" },
  previewList: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  miniAvatar: { width: 30, height: 30, borderRadius: 15 },
  miniLine: { height: 7, borderRadius: 4, opacity: 0.85 },
  miniPill: { width: 18, height: 18, borderRadius: 9 },
  foot: { color: colors.muted, fontSize: 11.5, lineHeight: 18, textAlign: "right", marginTop: 6 },
})));
