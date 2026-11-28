import React from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";

/** حقل بحث موحّد (غامق وفاتح): أيقونة بحث، زر مسح، ومعمول للكيبورد. */
export function SearchField({ value, onChangeText, placeholder, label }: { value: string; onChangeText: (v: string) => void; placeholder: string; label?: string }) {
  return (
    <View style={styles.box}>
      <Ionicons name="search" size={18} color={colors.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        style={styles.input}
        returnKeyType="search"
        autoCorrect={false}
        accessibilityLabel={label ?? placeholder}
      />
      {!!value && (
        <Pressable onPress={() => onChangeText("")} hitSlop={10} accessibilityLabel="امسح البحث">
          <Ionicons name="close-circle" size={18} color={colors.muted} />
        </Pressable>
      )}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    box: { flexDirection: "row-reverse", alignItems: "center", gap: 8, backgroundColor: colors.surface3, borderRadius: 16, paddingHorizontal: 14, minHeight: 46, borderWidth: 1, borderColor: colors.border },
    input: { flex: 1, color: colors.text, textAlign: "right", paddingVertical: 10, fontSize: 14 },
  }),
);
