import React, { useMemo, useState } from "react";
import { FlatList, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { nameIn, sortBySpeakers } from "@/lib/i18n-order";
import { tr } from "@/lib/i18n-runtime";

export type LangItem = { code: string; label: string; native: string };

/** قائمة لغات رأسية: بحث فوق، الاسم الأصلي + اسم صغير مترجم، وعلامة ✓ على المختارة. */
export function LanguageList({ items, selected, onSelect, uiLang, extraTop, partial }: { items: LangItem[]; selected: string; onSelect: (code: string) => void; uiLang: string; extraTop?: LangItem[]; partial?: (code: string) => boolean }) {
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const all = [...(extraTop ?? []), ...sortBySpeakers(items)];
    const n = q.trim().toLowerCase();
    if (!n) return all;
    return all.filter((l) => l.native.toLowerCase().includes(n) || l.label.includes(n) || l.code.toLowerCase() === n || nameIn(l.code, "en", "").toLowerCase().includes(n));
  }, [items, extraTop, q]);
  return (
    <View style={{ flex: 1 }}>
      <TextInput style={s.search} value={q} onChangeText={setQ} placeholder="دوّر على لغة…" placeholderTextColor={colors.muted} autoCorrect={false} />
      <FlatList
        data={rows}
        keyExtractor={(l) => l.code}
        style={{ flex: 1 }}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        initialNumToRender={20}
        removeClippedSubviews={false}
        contentContainerStyle={{ paddingBottom: 24 }}
        renderItem={({ item }) => (
          <Pressable accessibilityRole="button" onPress={() => onSelect(item.code)} style={s.row}>
            <View style={{ width: 24 }}>{selected === item.code ? <Ionicons name="checkmark-circle" size={22} color={colors.goldText} /> : null}</View>
            <View style={{ flex: 1, alignItems: "flex-end" }}>
              <Text style={s.native}>{item.native}</Text>
              <Text style={s.small}>{nameIn(item.code, uiLang, item.label)}{partial?.(item.code) ? " · " + tr("· ترجمة جزئية") : ""}</Text>
            </View>
          </Pressable>
        )}
        ListEmptyComponent={<Text style={s.small}>مفيش لغة بالاسم ده.</Text>}
      />
    </View>
  );
}
const s = themedStyles(() => StyleSheet.create({
  search: { margin: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, textAlign: "right", fontSize: 15 },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingHorizontal: 18, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  native: { color: colors.text, fontSize: 17, fontWeight: "600" },
  small: { color: colors.muted, fontSize: 12, marginTop: 2 },
}));
