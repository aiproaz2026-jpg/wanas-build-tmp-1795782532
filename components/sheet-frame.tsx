import React from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/constants/wanas";
import { radius, shadow } from "@/lib/design";
import { themedStyles } from "@/lib/theme-runtime";

/** إطار شيت موحّد: مقبض سحب، عنوان، زر إغلاق، خلفية معتمة، وحواف علوية 32. المحتوى children. */
export function SheetFrame({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: React.ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={styles.sheet}>
        <View style={styles.grabber} />
        {!!title && (
          <View style={styles.head}>
            <Text style={styles.title}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.x} accessibilityLabel="إغلاق">
              <Ionicons name="close" size={18} color={colors.muted} />
            </Pressable>
          </View>
        )}
        {children}
      </View>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    backdrop: { ...StyleSheet.absoluteFill as object, backgroundColor: "rgba(0,0,0,0.55)" },
    sheet: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: colors.surface, borderTopLeftRadius: radius.xl + 2, borderTopRightRadius: radius.xl + 2, paddingTop: 10, paddingBottom: 28, ...shadow.float },
    grabber: { alignSelf: "center", width: 42, height: 5, borderRadius: 3, backgroundColor: colors.muted, opacity: 0.45, marginBottom: 14 },
    head: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 22, paddingBottom: 12 },
    title: { color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold" },
    x: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  }),
);
