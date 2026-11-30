import React, { useMemo, useState } from "react";
import { View, Text, TextInput, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Pressable } from "@/components/sound-pressable";
import { DrawnIcon } from "@/components/premium-ui";
import { SETTINGS_INDEX, keysFor, type SettingsEntry } from "@/lib/settings-index";
import { colors } from "@/constants/wanas";
import { tr } from "@/lib/i18n-runtime";

/** يشيل التشكيل ويوحّد الألف والياء والتاء المربوطة عشان البحث يلقط أي كتابة. */
export function normSearch(s: string): string {
  return s.toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\u0623\u0625\u0622]/g, "\u0627")
    .replace(/\u0649/g, "\u064A")
    .replace(/\u0629/g, "\u0647")
    .replace(/\s+/g, " ").trim();
}

export type SearchHit = SettingsEntry & { shown: string };

export function searchSettings(q: string, extra: SettingsEntry[] = []): SearchHit[] {
  const n = normSearch(q);
  if (!n) return [];
  const words = n.split(" ");
  const out: SearchHit[] = [];
  for (const e of [...extra, ...SETTINGS_INDEX]) {
    const shown = tr(e.title);
    const hay = normSearch(`${e.title} ${shown} ${e.sub ?? ""} ${e.sub ? tr(e.sub) : ""} ${keysFor(e)}`);
    if (words.every((w) => hay.includes(w))) out.push({ ...e, shown });
  }
  return out.slice(0, 8);
}

/** حقل بحث مشترك في شاشات الإعدادات: بيفلتر العناوين والكلمات المفتاحية ويفتح الشاشة بلمسة. */
export function SettingsSearch({ extra }: { extra?: SettingsEntry[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const hits = useMemo(() => searchSettings(q, extra), [q, extra]);
  return (
    <View style={styles.wrap}>
      <View style={styles.field}>
        <DrawnIcon name={"search-outline" as never} size={18} color={colors.muted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={tr("ابحث في الإعدادات")}
          placeholderTextColor={colors.muted}
          style={styles.input}
          textAlign="right"
          returnKeyType="search"
          accessibilityLabel={tr("ابحث في الإعدادات")}
          testID="settings-search"
        />
        {!!q && (
          <Pressable onPress={() => setQ("")} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr("مسح")}>
            <DrawnIcon name={"close-outline" as never} size={18} color={colors.muted} />
          </Pressable>
        )}
      </View>
      {!!q.trim() && (
        <View style={styles.results}>
          {hits.length === 0 && <Text style={styles.none}>{tr("مفيش نتيجة")}</Text>}
          {hits.map((h) => (
            <Pressable key={h.to + h.title} style={styles.hit} onPress={() => { setQ(""); router.push(h.to as never); }} accessibilityRole="button" accessibilityLabel={h.shown}>
              <DrawnIcon name={h.icon as never} size={20} color={colors.goldText} />
              <View style={{ flex: 1 }}>
                <Text style={styles.hitTitle}>{h.shown}</Text>
                {!!h.sub && <Text style={styles.hitSub} numberOfLines={1}>{tr(h.sub)}</Text>}
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  field: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, minHeight: 48 },
  input: { flex: 1, color: colors.text, fontSize: 14, paddingVertical: 10 },
  results: { gap: 8 },
  none: { color: colors.muted, fontSize: 13, textAlign: "center", paddingVertical: 8 },
  hit: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface2, borderRadius: 14, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 11 },
  hitTitle: { color: colors.text, fontSize: 14, fontWeight: "700", textAlign: "right" },
  hitSub: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 1 },
});
