import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { AppIcon } from "@/components/app-icon";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";

/** عنوان قسم بأيقونة مرسومة في بلاطة مدوّرة (نفس لغة التصميم المعتمد). */
export function SectionTitle({ icon, title }: { icon: string; title: string }) {
  return (
    <View style={s.row}>
      <Text style={s.title}>{title}</Text>
      <View style={s.tile}><AppIcon name={icon} size={22} /></View>
    </View>
  );
}

/** بلاطة أيقونة كبيرة بهالة ذهبية خفيفة للكروت الرئيسية. */
export function HeroTile({ icon, size = 64 }: { icon: string; size?: number }) {
  return (
    <View style={[s.hero, { width: size + 14, height: size + 14, borderRadius: (size + 14) / 2.4 }]}>
      <AppIcon name={icon} size={size} />
    </View>
  );
}

/** حالة فاضية: أيقونة مرسومة كبيرة + نص. */
export function EmptyState({ icon, text }: { icon: string; text: string }) {
  return (
    <View style={s.empty}>
      <View style={s.emptyTile}><AppIcon name={icon} size={52} /></View>
      <Text style={s.emptyTx}>{text}</Text>
    </View>
  );
}

const s = themedStyles(() => StyleSheet.create({
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 10, marginTop: 14, marginBottom: 2 },
  title: { color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  tile: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", gap: 12, marginTop: 28, paddingHorizontal: 20 },
  emptyTile: { width: 84, height: 84, borderRadius: 28, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  emptyTx: { color: colors.muted, fontSize: 12.5, textAlign: "center", lineHeight: 20 },
  hero: { backgroundColor: "#F2C85B14", borderWidth: 1, borderColor: "#F2C85B40", alignItems: "center", justifyContent: "center" },
}));
