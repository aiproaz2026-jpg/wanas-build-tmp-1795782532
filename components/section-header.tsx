import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { DrawnIcon } from "@/components/premium-ui";
import { Ionicons } from "@expo/vector-icons";

/**
 * هيدر شاشة قسم (الرسائل / المجالس) — نفس شكل الموك: علامة ونس + W ذهبية،
 * عنوان في النص، جرس بعدّاد وبحث على اليمين، وترس الإعدادات على الشمال.
 * الإعدادات بتفتح إعدادات القسم نفسه (مش إعدادات التطبيق العامة).
 */
export function SectionHeader({
  title,
  onSettings,
  onSearch,
  onBell,
  bellCount = 0,
  settingsLabel,
  searchLabel,
  bellLabel,
  bg,
  text,
  muted,
  accent,
  accentText,
  border,
}: {
  title: string;
  onSettings?: () => void;
  onSearch?: () => void;
  onBell?: () => void;
  bellCount?: number;
  settingsLabel: string;
  searchLabel: string;
  bellLabel: string;
  bg: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
  border: string;
}) {
  return (
    <View style={[styles.bar, { backgroundColor: bg }]}>
      <View style={styles.side}>
        {onBell ? (
          <Pressable onPress={onBell} style={styles.icon} accessibilityRole="button" accessibilityLabel={bellLabel} hitSlop={6}>
            <Ionicons name="notifications-outline" size={22} color={text} />
            {bellCount > 0 ? (
              <View style={[styles.badge, { backgroundColor: "#E5484D" }]}>
                <Text style={styles.badgeTx}>{bellCount > 9 ? "9+" : bellCount}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}
        {onSearch ? (
          <Pressable onPress={onSearch} style={styles.icon} accessibilityRole="button" accessibilityLabel={searchLabel} hitSlop={6}>
            <Ionicons name="search" size={22} color={text} />
          </Pressable>
        ) : null}
      </View>

      <Text style={[styles.title, { color: text }]} numberOfLines={1}>{title}</Text>

      <View style={[styles.side, styles.sideEnd]}>
        {onSettings ? (
          <Pressable onPress={onSettings} style={[styles.icon, { borderColor: border }]} accessibilityRole="button" accessibilityLabel={settingsLabel} hitSlop={6}>
            <Ionicons name="settings-outline" size={20} color={text} />
          </Pressable>
        ) : null}
        <View style={styles.brandRow}>
          <Text style={[styles.brandTx, { color: text }]}>WANAS</Text>
          <View style={[styles.brandW, { backgroundColor: accent }]}>
            <Text style={[styles.brandWtx, { color: accentText }]}>W</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, minHeight: 56 },
  side: { flexDirection: "row-reverse", alignItems: "center", gap: 6, flex: 1 },
  sideEnd: { justifyContent: "flex-start" },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "transparent" },
  badge: { position: "absolute", top: 2, right: 2, minWidth: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
  badgeTx: { color: "#fff", fontSize: 9.5, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  title: { fontSize: 20, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "center", flexShrink: 1 },
  brandRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
  brandTx: { fontSize: 15, fontFamily: "Cairo_900Black", fontWeight: "900", letterSpacing: 0.6 },
  brandW: { width: 26, height: 26, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  brandWtx: { fontSize: 15, fontFamily: "Cairo_900Black", fontWeight: "900" },
});
