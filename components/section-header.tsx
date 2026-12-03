import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { DrawnIcon } from "@/components/premium-ui";
import { badgeStyleFor } from "@/lib/theme-runtime";
import { GradientFill } from "@/components/gradient-box";
import { Ionicons } from "@expo/vector-icons";

/**
 * هيدر شاشة قسم (الرسائل / المجالس) — نفس شكل الموك: علامة ونس + W ذهبية،
 * عنوان في النص، جرس بعدّاد وبحث على اليمين، وترس الإعدادات على الشمال.
 * الإعدادات بتفتح إعدادات القسم نفسه (مش إعدادات التطبيق العامة).
 */
export function SectionHeader({
  title,
  onSettings,
  onMenu,
  onBell,
  bellCount = 0,
  settingsLabel,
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
  /** زرار الثلاث شرط — جنب جرس الإشعارات في نفس الصف */
  onMenu?: () => void;
  onBell?: () => void;
  bellCount?: number;
  settingsLabel: string;
  bellLabel: string;
  bg: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
  border: string;
}) {
  const bs = badgeStyleFor(bg, accent);
  return (
    <View style={[styles.bar, { backgroundColor: bg }]}>
      {/* اليمين: علامة ونس */}
      <View style={styles.brandRow}>
        <Text style={[styles.brandTx, { color: text }]}>WANAS</Text>
        <View style={[styles.brandW, { backgroundColor: accent }]}>
          <Text style={[styles.brandWtx, { color: accentText }]}>W</Text>
        </View>
      </View>

      <Text style={[styles.title, { color: text }]} numberOfLines={1}>{title}</Text>

      {/* الشمال: جرس · إعدادات القسم · ☰ أقصى الشمال */}
      <View style={[styles.side, styles.sideEnd]}>
        {onBell ? (
          <Pressable onPress={onBell} style={styles.icon} accessibilityRole="button" accessibilityLabel={bellLabel} hitSlop={6}>
            <Ionicons name="notifications-outline" size={22} color={text} />
            {bellCount > 0 ? (
              <View style={[styles.badge, bs.solid ? { backgroundColor: bs.solid } : null, bs.border ? { borderWidth: 1, borderColor: bs.border } : null, bs.shadow ? { shadowColor: "#000", shadowOpacity: 0.45, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 6 } : null]}>
              {bs.gradient ? <View style={[StyleSheet.absoluteFill, { borderRadius: 8, overflow: "hidden", opacity: bs.opacity ?? 0.66 }]}><GradientFill colors={bs.gradient} /></View> : null}
                <Text style={[styles.badgeTx, { color: bs.text }]}>{bellCount > 9 ? "9+" : bellCount}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}
        {onSettings ? (
          <Pressable onPress={onSettings} style={[styles.icon, { borderColor: border }]} accessibilityRole="button" accessibilityLabel={settingsLabel} hitSlop={6}>
            <Ionicons name="settings-outline" size={20} color={text} />
          </Pressable>
        ) : null}
        {onMenu ? (
          <Pressable onPress={onMenu} style={styles.icon} accessibilityRole="button" accessibilityLabel="القائمة" hitSlop={6}>
            <Ionicons name="menu" size={22} color={text} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, minHeight: 56 },
  side: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  sideEnd: { justifyContent: "flex-start" },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "transparent" },
  badge: { position: "absolute", top: 2, right: 2, minWidth: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
  badgeTx: { color: "#fff", fontSize: 9.5, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  title: { flex: 1, fontSize: 20, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "center", flexShrink: 1 },
  brandRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
  brandTx: { fontSize: 15, fontFamily: "Cairo_900Black", fontWeight: "900", letterSpacing: 0.6 },
  brandW: { width: 26, height: 26, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  brandWtx: { fontSize: 15, fontFamily: "Cairo_900Black", fontWeight: "900" },
});
