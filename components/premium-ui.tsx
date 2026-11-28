import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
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

const ION_TO_ART: Record<string, string> = {
  "image-outline": "camera", "images-outline": "camera", "videocam-outline": "videocam", "document-outline": "doc", "document-text-outline": "doc",
  "mic-outline": "mic", "sparkles-outline": "sparkle", "musical-notes-outline": "music", "link-outline": "link", "pin-outline": "pushpin",
  "pricetag-outline": "tag", "notifications-off-outline": "mute", "people-circle-outline": "users", "location-outline": "pin",
  "briefcase-outline": "briefcase", "school-outline": "cap", "heart-outline": "heart", "flag-outline": "sign", "ban-outline": "close",
  "radio-button-on-outline": "record", "lock-closed-outline": "lock", "create-outline": "pencil", "add-circle-outline": "sparkle", "stats-chart-outline": "chart", "mail-unread-outline": "envelope", "radio-outline": "record", "archive-outline": "briefcase", "settings-outline": "gear", "mic": "mic", "play-circle-outline": "clapper", "shield-checkmark-outline": "shield", "cloud-download-outline": "doc", "trash-outline": "close", "key-outline": "key", "call-outline": "phone", "volume-high-outline": "speaker", "moon-outline": "moon", "bookmark-outline": "star", "time-outline": "clock", "people-outline": "users", "gift-outline": "gift", "camera-outline": "camera", "chatbubble-ellipses-outline": "chat", "trophy-outline": "trophy", "eye-outline": "user", "qr-code-outline": "link", "cash-outline": "bag",
};
/** أيقونة مرسومة لو ليها مقابل، وإلا أيقونة النظام. */
export function DrawnIcon({ name, size = 22, color }: { name: string; size?: number; color?: string }) {
  const art = ION_TO_ART[name];
  if (art) return <AppIcon name={art} size={Math.round(size * 1.25)} />;
  return <Ionicons name={name as never} size={size} color={color} />;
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
